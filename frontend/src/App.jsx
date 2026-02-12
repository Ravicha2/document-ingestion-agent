import { useState, useEffect } from 'react';
import { realtimeRag } from './ragSubscription';


function App() {
  const [runId, setRunId] = useState(() => {
    const saved = localStorage.getItem('rag_run_id');
    return saved || null;
  });
  const [fileName, setFileName] = useState(() => {
    return localStorage.getItem('rag_file_name') || null;
  });
  useEffect(() => {
    if (runId) {
        localStorage.setItem('rag_run_id', runId);
    } else {
        localStorage.removeItem('rag_run_id');
    }
}, [runId]);
useEffect(() => {
  if (fileName) {
    localStorage.setItem('rag_file_name', fileName);
  } else {
    localStorage.removeItem('rag_file_name');
  }
}, [fileName]);
  
  // Use our custom hook
  const { status, message, percent, action } = realtimeRag(runId);

  const handleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setFileName(file.name);

    const formData = new FormData();
    formData.append('file', file);

    try {
      // Upload to your NestJS Backend
      const res = await fetch('http://localhost:3000/ingest-file/pdf', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      console.log("[data]:", data)
      // Setting runId triggers the Realtime Hook
      setRunId(data.runId); 
    } catch (err) {
      console.error(err);
    }
  };

  const getProgressColor = () => {
    if (status === 'COMPLETED') return '#10B981'; // Green
    if (status === 'FAILED') return '#EF4444';    // Red
    return '#3B82F6';                             // Blue
  };

  return (
    <div style={{ padding: '2rem', maxWidth: '600px', margin: '0 auto' }}>
      <h1>RAG Ingestion Agent</h1>
      
      <div style={{ marginBottom: '20px' }}>
        <input type="file" onChange={handleUpload} accept="application/pdf" />
      </div>
      
      <div style={{ 
          marginTop: '20px', 
          border: '1px solid #e5e7eb', 
          borderRadius: '8px', 
          padding: '24px',
          boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
      }}>
        {runId && (
            <div style={{ 
                marginBottom: '20px', 
                paddingBottom: '15px', 
                borderBottom: '1px solid #f3f4f6',
                fontSize: '0.9rem', 
                color: '#6B7280' 
            }}>
                <div style={{ marginBottom: '8px' }}>
                    <span style={{ color: '#6B7280' }}>File: </span>
                    <strong>{fileName || 'Unknown File'}</strong>
                </div>
                <div>
                    <span style={{ color: '#6B7280' }}>Run ID: </span>
                    <code style={{ background: '#F3F4F6', padding: '2px 6px', borderRadius: '4px', border: '1px solid #E5E7EB' }}>
                        {runId}
                    </code>
                </div>
            </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
            <h3 style={{ margin: 0 }}>Status: {status}</h3>
            {/* Display the granular Action */}
            <span style={{ fontWeight: 'bold', color: '#6B7280' }}>
                {action}
            </span>
        </div>
        
        <p style={{ color: '#4B5563', marginBottom: '15px' }}>{message}</p>
        
        {/* Progress Bar Container */}
        <div style={{ 
            background: '#E5E7EB', 
            width: '100%', 
            height: '24px', 
            borderRadius: '12px', 
            overflow: 'hidden',
            position: 'relative' 
        }}>
          {/* Progress Fill */}
          <div style={{ 
            background: getProgressColor(), 
            width: `${percent}%`, 
            height: '100%',
            transition: 'width 0.3s ease-in-out',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end'
          }}>
          </div>
           {/* Percentage Text Overlay (Centered) */}
           <div style={{
              position: 'absolute',
              width: '100%',
              height: '100%',
              top: 0,
              left: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '12px',
              fontWeight: 'bold',
              color: percent > 55 ? 'white' : 'black'
          }}>
              {percent}%
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;