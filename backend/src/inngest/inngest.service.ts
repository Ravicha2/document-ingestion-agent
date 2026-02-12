import { Injectable } from '@nestjs/common';
import { inngestClient } from './inngest.client';
import * as path from 'path';

@Injectable()
export class InngestService {
    async sendTestEvent(name: string) {
        try {
            await inngestClient.send({
                name: 'test/hello.world',
                data: { name },
            });
            return { status: 'Hello World Event Sent', name };
        } catch (error) {
            console.error("Failed to send event to Inngest Dev Server:", error);
        }
    }
    
    async sendRAGIngestion(filePath:string, runId: string) {
        try {
            await inngestClient.send({
                name: "app/pdf.uploaded",
                data: {
                    filePath,
                    runId,
                    fileName: path.basename(filePath)
                },
            });
            return { status: 'RAG Event Sent', runId }
        } catch (error){
            console.error("Failed to send event to Inngest Dev Server:", error);
        }
    }

    async sendFileDeletion(fileName: string) {
        try {
            await inngestClient.send({
                name: "app/file.delete",
                data: { fileName },
            });
            return { status: 'Delete Event Sent', fileName };
        } catch (error) {
            console.error("Failed to send delete event:", error);
        }
    }
}
