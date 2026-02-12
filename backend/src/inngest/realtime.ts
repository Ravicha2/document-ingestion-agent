// import { channel, topic } from '@inngest/realtime';

export const getChannelId = (runId: string) => `job-${runId}`;

// export const getJobChannel:any = (runId: string) => {
//   return channel(getChannelId(runId))
//   .addTopic(topic("progress").type<{
//     status: 'PROCESSING' | 'COMPLETED' | 'FAILED',
//     message: string,
//     step?: number
//   }>());
// };