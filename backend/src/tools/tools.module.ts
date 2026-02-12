import { Module } from '@nestjs/common';
import { ToolsService } from './tools.service';
import { GraphService } from './graph.service';
import { AgeGraphService } from './age.service';
@Module({
  providers: [GraphService, ToolsService, AgeGraphService], 
  exports: [GraphService, ToolsService, AgeGraphService], 
})
export class ToolsModule {}