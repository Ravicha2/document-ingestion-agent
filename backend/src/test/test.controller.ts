import { Controller, Post, Body } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiProperty } from '@nestjs/swagger'
import { inngestClient } from 'src/inngest/inngest.client';

class TestEventDto {
    @ApiProperty({ example: 'test/hello.world' })
    name: string;

    @ApiProperty({ example: {message: 'Hello from Swagger'} })
    data: any;
}

@ApiTags('Inngest Testing')
@Controller('test')
export class TestController {

    @Post('trigger')
    @ApiOperation({ summary: 'Manually trigger an Inngest event' })
    async triggerEvent(@Body() body: TestEventDto) {
        await inngestClient.send({
            name: body.name,
            data: body.data,
        });
        return { success: true, message: `Sent event ${body.name}` }
    }
}
