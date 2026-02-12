import { Inngest } from 'inngest';
import { realtimeMiddleware } from "@inngest/realtime/middleware";

export const inngestClient:any = new Inngest({ 
    id: "app_worker",
    middleware: [realtimeMiddleware()],
    eventKey: process.env.INNGEST_EVENT_KEY, 
});