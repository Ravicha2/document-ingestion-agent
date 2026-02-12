import { 
    Controller, 
    UploadedFile, 
    UseInterceptors, 
    Post, Get, Param, Delete,
    InternalServerErrorException 
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiConsumes, ApiBody, ApiParam, ApiOperation } from '@nestjs/swagger';
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs';
import * as path from 'path';
import { InngestService } from 'src/inngest/inngest.service';
import { getSubscriptionToken } from '@inngest/realtime';
import { inngestClient } from 'src/inngest/inngest.client';
import { getChannelId } from 'src/inngest/realtime';

@ApiTags('RAG Workflow')
@Controller('ingest-file')
export class IngestFileController {
    constructor(
        private readonly inngestService: InngestService,
        ) {}

    @Post('pdf')
    @ApiOperation({ summary: 'upload PDF, save to disk, then Trigger event' })
    @ApiConsumes('multipart/form-data')
    @ApiBody({
        schema: {
            type: 'object',
            properties: {
                file: { type: 'string', format: 'binary' },
            },
        },
    })
    @UseInterceptors(FileInterceptor('file'))
    async uploadPdf(@UploadedFile() file: Express.Multer.File) {
        const runId = uuidv4();

        const uploadDir = './uploads';
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

        const filePath = path.join(uploadDir, `${runId}-${file.originalname}`);
        fs.writeFileSync(filePath, file.buffer);

        await this.inngestService.sendRAGIngestion(filePath, runId)
        return { runId, message: "Upload Successful" }
    }

    @Get('token/:runId')
    async getRealtimeToken(@Param('runId') runId:string) {

        if (!process.env.INNGEST_SIGNING_KEY) {
            console.error("Signing Key is missing");
            throw new InternalServerErrorException("Configuration Error");
        }
        const channelName = getChannelId(runId)
        console.log("[getToken] will get subscription token for:", channelName)

        const token = await getSubscriptionToken(inngestClient, {
            channel: channelName,
            topics: ["progress"],
        })
        console.log("token generated: ", token)
        return { token };
    }

    @Delete(':fileName')
    @ApiOperation({ summary: 'Trigger background deletion for file and data' })
    async deleteFile(@Param('fileName') fileName: string) {
        await this.inngestService.sendFileDeletion(fileName);
        return { 
            message: "Deletion process initiated in background", 
            fileName 
        };
    }
}
