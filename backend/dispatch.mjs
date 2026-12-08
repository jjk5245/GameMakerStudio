import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

/** Launches one durable execution per job, even when DynamoDB redelivers a stream event. */
export async function handler({ Records }) {
  await Promise.all(Records.map(async ({ dynamodb: { NewImage: item } }) => {
    const input = { pk: item.pk.S, sk: item.sk.S, id: item.id.S };
    try {
      await sfn.send(new StartExecutionCommand({
        stateMachineArn: process.env.STATE_MACHINE, name: input.id, input: JSON.stringify(input),
      }));
    } catch (error) {
      if (error.name !== 'ExecutionAlreadyExists') throw error;
    }
  }));
}
