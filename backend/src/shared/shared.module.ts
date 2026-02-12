import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { InngestModule } from 'src/inngest/inngest.module';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        InngestModule,
    ],
    exports: [InngestModule]
})
export class SharedModule {}
