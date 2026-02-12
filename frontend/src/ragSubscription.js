import { useState, useEffect, useMemo, useCallback } from 'react';
import { useInngestSubscription } from '@inngest/realtime/hooks';

const getSavedState = (runId) => {
    if (!runId) return { data: null, batchCount: 0 };
    try {
        const saved = localStorage.getItem(`rag_progress_${runId}`);
        return saved ? JSON.parse(saved) : { data: null, batchCount: 0 };
    } catch (e) {
        console.error("Parse error", e);
        return { data: null, batchCount: 0 };
    }
};

export const realtimeRag = (runId) => {
    // 1. Connection / Auth Logic (kept your refreshToken approach)
    const getRefreshedToken = useCallback(async () => {
        try {
            const res = await fetch(`http://localhost:3000/ingest-file/token/${runId}`)
            if (!res.ok) return null;
            const data = await res.json();
            return data.token;
        } catch (err) {
            console.error("Token fetch error", err);
            return null;
        }
    }, [runId]);

    const subscriptionOptions = useMemo(() => {
        return { 
            refreshToken: getRefreshedToken,
            enabled: !!runId,
        }
    }, [getRefreshedToken, runId]);

    const { latestData, state: connectionState } = useInngestSubscription(subscriptionOptions);

    // 2. STATE: Hold both the last data AND the cumulative batch count
    const [persistentState, setPersistentState] = useState(() => getSavedState(runId));

    // 3. Reset state when RunID changes
    useEffect(() => {
        setPersistentState(getSavedState(runId));
    }, [runId]);

    // 4. Update State & Storage when new WebSocket data arrives
    useEffect(() => {
        if (latestData?.data) {
            setPersistentState((prev) => {
                // Determine if we need to increment the batch count
                const isEmbedding = latestData.data.action === 'Embedding';
                
                // If action is embedding, add 1 to previous count. Otherwise keep previous count.
                const newCount = isEmbedding ? (prev.batchCount || 0) + 1 : (prev.batchCount || 0);

                const newState = {
                    data: latestData.data,
                    batchCount: newCount
                };

                // Save to storage immediately
                if (runId) {
                    localStorage.setItem(`rag_progress_${runId}`, JSON.stringify(newState));
                }

                return newState;
            });
        }
    }, [latestData, runId]);

    // 5. Calculate UI State
    const uiState = useMemo(() => {
        // Use the persistentState (which contains live updates OR loaded storage data)
        if (persistentState.data) {
            return normalizeData(persistentState.data, persistentState.batchCount);
        }

        // Default / Idle State
        return {
            status: connectionState === 'active' ? 'CONNECTED' : 'NOT CONNECTED',
            message: connectionState === 'active' ? 'Waiting for updates...' : 'Waiting for upload...',
            action: 'Idle',
            percent: 0
        };
    }, [persistentState, connectionState]);

    return uiState;
};

// Pure function: Now accepts batchCount as an argument instead of using a global variable
const normalizeData = (data, currentBatchCount) => {
    console.log(data)
    const status = data.status || 'PROCESSING';
    const isDone = status === 'COMPLETED';

    let percentProgress = 0;
    let statusReport;

    if (data.action === 'Embedding') {
        // Use the passed count, not a global variable
        percentProgress = Math.floor((currentBatchCount / data.totalBatches) * 70) + 30;
        statusReport = `Saved ${currentBatchCount} out of ${data.totalBatches} Batch`;
    } else {
        percentProgress = data.percent;
        statusReport = data.message;
    }
    
    return {
        status: status,
        message: statusReport || (isDone ? 'Finished' : 'Processing...'),
        action: data.action || (isDone ? 'Done' : 'Processing'),
        percent: isDone ? 100 : (percentProgress || 0)
    };
};