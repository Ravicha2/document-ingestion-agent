import { inngestClient } from "../inngest.client";
import { ToolsService } from "src/tools/tools.service";
import * as fs from 'fs';
import * as path from 'path';

export const createDeletionWorker = (toolsService: ToolsService) => {
  return inngestClient.createFunction(
    { id: "file-deletion-cascade" },
    { event: "app/file.delete" },
    async ({ event, step }) => {
      const { fileName } = event.data;

      // 1. Database Cleanup (Postgres & Neo4j)
      await step.run("cleanup-databases", async () => {
        return await toolsService.deleteFile(fileName);
      });

      // 2. Disk Cleanup
      await step.run("delete-from-disk", async () => {
        const filePath = path.join('./uploads', fileName);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      });

      return { deleted: fileName };
    }
  );
};