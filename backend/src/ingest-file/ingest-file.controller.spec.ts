import { Test, TestingModule } from '@nestjs/testing';
import { IngestFileController } from './ingest-file.controller';

describe('IngestFileController', () => {
  let controller: IngestFileController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [IngestFileController],
    }).compile();

    controller = module.get<IngestFileController>(IngestFileController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
