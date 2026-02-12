import { inngestClient } from "../inngest.client";

export const helloWorldFunction:any = inngestClient.createFunction(
    { id: 'hello-world' } ,// unique id for function, should be meaningful
    { event: 'test/hello.world' }, // The event trigger
    async ({ event, step }) => {
        await step.sleep('wait-a-sec', '1s');
        return { message: `Hello, ${event.data.name}!` };
    }
);