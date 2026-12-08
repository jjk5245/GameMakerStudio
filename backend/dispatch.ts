import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

interface StreamEvent {
  Records: { dynamodb: { NewImage: Record<'pk' | 'sk' | 'id', { S: string }> } }[];
}

const sfn = new SFNClient({});

/** Launches one durable execution per job, even when DynamoDB redelivers a stream event. */
export async function handler({ Records }: StreamEvent) {
  await Promise.all(Records.map(async ({ dynamodb: { NewImage: item } }) => {
    const input = { pk: item.pk.S, sk: item.sk.S, id: item.id.S };
    try {
      await sfn.send(new StartExecutionCommand({
        stateMachineArn: process.env.STATE_MACHINE, name: input.id, input: JSON.stringify(input),
      }));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'ExecutionAlreadyExists') throw error;
    }
  }));
}
