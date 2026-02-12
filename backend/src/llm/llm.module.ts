import { Module, Global } from '@nestjs/common';
import { AzureChatOpenAI, AzureOpenAIEmbeddings } from "@langchain/openai";

@Global()
@Module({
    providers: [
        {
            provide: AzureChatOpenAI,
            useFactory: () => {
                if (process.env.APP_ROLE === 'api') {
                    return null
                }
                return new AzureChatOpenAI({
                    azureOpenAIApiKey: process.env.AZURE_OPENAI_API_KEY,
                    azureOpenAIApiInstanceName : process.env.AZURE_OPENAI_API_INSTANCE_NAME,
                    azureOpenAIApiDeploymentName : process.env.AZURE_OPENAI_API_DEPLOYMENT_NAME,
                    azureOpenAIApiVersion : process.env.AZURE_OPENAI_API_VERSION,
                    // temperature: 0.7,
                    // timeout: 10_000,
                });
            },
        },
        {
            provide: AzureOpenAIEmbeddings,
            useFactory: () => {
                if (process.env.APP_ROLE === 'api') {
                    return null
                }
                return new AzureOpenAIEmbeddings({
                    azureOpenAIApiKey: process.env.AZURE_OPENAI_API_KEY,
                    azureOpenAIApiInstanceName : process.env.AZURE_OPENAI_API_INSTANCE_NAME,
                    azureOpenAIApiDeploymentName : process.env.AZURE_OPENAI_API_EMBEDDING_DEPLOYMENT_NAME,
                    azureOpenAIApiVersion : process.env.AZURE_OPENAI_API_VERSION,
                });
            },
        }
    ],
    exports: [AzureChatOpenAI, AzureOpenAIEmbeddings]
})
export class LlmModule {}