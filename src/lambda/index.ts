import { DecryptCommand, KMSClient } from '@aws-sdk/client-kms';
import {
  DeleteParameterCommand,
  ListTagsForResourceCommand,
  PutParameterCommand,
  type PutParameterCommandInput,
  SSMClient,
} from '@aws-sdk/client-ssm';

const ACCESS_DENIED_RETRIES = 6;
const RESPONSE_RETRIES = 3;
const RETRY_DELAY_MS = 5_000;
const REQUEST_ID_TAG = 'cdk-encrypted-parameter:request-id';

export interface EncryptedParameterEvent {
  RequestType: 'Create' | 'Update' | 'Delete';
  ResponseURL: string;
  StackId: string;
  RequestId: string;
  LogicalResourceId: string;
  PhysicalResourceId?: string;
  ResourceProperties: {
    ParameterName: string;
    KeyId: string;
    CiphertextBlob: string;
    EncryptionContext?: Record<string, string>;
    Description?: string;
    EncryptionKeyId?: string;
  };
}

/**
 * CloudFormation custom resource handler. It always reports the outcome to CloudFormation, so that a failure
 * fails the deployment. Never log the event: ResponseURL is a presigned URL.
 */
export async function handler(event: EncryptedParameterEvent): Promise<void> {
  // After a failed create, CloudFormation sends a delete for the ID it was given. Use the parameter name as the ID
  // only once the parameter is ours. Otherwise, a name conflict would delete the existing parameter.
  let physicalResourceId = event.PhysicalResourceId ?? event.RequestId;
  let failure: string | undefined;

  try {
    if (event.RequestType === 'Delete') {
      await retry(() => remove(event), ACCESS_DENIED_RETRIES, isAccessDenied);
    } else {
      await retry(() => decryptAndStore(event), ACCESS_DENIED_RETRIES, isAccessDenied);
      physicalResourceId = event.ResourceProperties.ParameterName;
    }
    console.log(`${event.RequestType} succeeded`);
  } catch (error) {
    failure = describe(error);
    console.error(`${event.RequestType} failed:`, failure);
  }

  await respond(event, physicalResourceId, failure);
}

async function decryptAndStore(event: EncryptedParameterEvent): Promise<void> {
  const props = event.ResourceProperties;
  const kms = new KMSClient({ region: props.KeyId.split(':')[3] });
  const { Plaintext } = await kms.send(
    new DecryptCommand({
      CiphertextBlob: Buffer.from(props.CiphertextBlob, 'base64'),
      KeyId: props.KeyId,
      EncryptionContext: props.EncryptionContext,
    }),
  );

  const input: PutParameterCommandInput = {
    Name: props.ParameterName,
    Value: decodeText(Plaintext),
    Type: 'SecureString',
    // Set every option, so that removing one from the template resets it instead of keeping the old setting.
    Tier: 'Standard',
    KeyId: props.EncryptionKeyId ?? 'alias/aws/ssm',
    Description: props.Description ?? '',
  };

  if (event.RequestType === 'Create') {
    await create(input, event.RequestId);
  } else {
    await put({ ...input, Overwrite: true });
  }
}

/** Creates the parameter, and fails if something else already created one with this name. */
async function create(input: PutParameterCommandInput, requestId: string): Promise<void> {
  try {
    await put({ ...input, Overwrite: false, Tags: [{ Key: REQUEST_ID_TAG, Value: requestId }] });
  } catch (error) {
    // The SDK and Lambda both retry, so an earlier attempt at this same request may have created it.
    if ((error as Error).name !== 'ParameterAlreadyExists' || !(await wasCreatedBy(requestId, input.Name))) {
      throw error;
    }
  }
}

async function wasCreatedBy(requestId: string, name: string | undefined): Promise<boolean> {
  const { TagList } = await new SSMClient({}).send(
    new ListTagsForResourceCommand({ ResourceType: 'Parameter', ResourceId: name }),
  );
  return !!TagList?.some((tag) => tag.Key === REQUEST_ID_TAG && tag.Value === requestId);
}

async function put(input: PutParameterCommandInput): Promise<void> {
  try {
    await new SSMClient({}).send(new PutParameterCommand(input));
  } catch (error) {
    // Validation errors can quote the rejected value, and the message ends up in the logs and stack events.
    const { name, message } = error as Error;
    throw Object.assign(new Error(message.replaceAll(input.Value as string, '[REDACTED]')), { name });
  }
}

async function remove(event: EncryptedParameterEvent): Promise<void> {
  const name = event.ResourceProperties.ParameterName;
  if (event.PhysicalResourceId !== name) {
    return; // The create failed, so a parameter with this name belongs to something else.
  }
  try {
    await new SSMClient({}).send(new DeleteParameterCommand({ Name: name }));
  } catch (error) {
    if ((error as Error).name !== 'ParameterNotFound') {
      throw error;
    }
  }
}

function decodeText(plaintext: Uint8Array | undefined): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(plaintext);
  } catch {
    throw new Error('The decrypted value is not UTF-8 text. Base64-encode binary values before encrypting them.');
  }
  if (!text) {
    throw new Error('The decrypted value is empty.');
  }
  return text;
}

async function retry(
  operation: () => Promise<void>,
  retries: number,
  isRetryable: (error: unknown) => boolean,
): Promise<void> {
  try {
    return await operation();
  } catch (error) {
    if (retries === 0 || !isRetryable(error)) {
      throw error;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return retry(operation, retries - 1, isRetryable);
}

/** A new role's permissions can take several seconds to take effect, so a denied request may succeed shortly after. */
function isAccessDenied(error: unknown): boolean {
  return (error as Error).name === 'AccessDeniedException';
}

async function respond(
  event: EncryptedParameterEvent,
  physicalResourceId: string,
  failure: string | undefined,
): Promise<void> {
  const body = JSON.stringify({
    Status: failure ? 'FAILED' : 'SUCCESS',
    Reason: failure,
    PhysicalResourceId: physicalResourceId,
    StackId: event.StackId,
    RequestId: event.RequestId,
    LogicalResourceId: event.LogicalResourceId,
  });

  const upload = async () => {
    // The presigned URL is signed for an empty content type.
    const response = await fetch(event.ResponseURL, { method: 'PUT', headers: { 'content-type': '' }, body });
    if (!response.ok) {
      throw new Error(`CloudFormation response upload failed with HTTP ${response.status}`);
    }
  };
  await retry(upload, RESPONSE_RETRIES, () => true);
}

function describe(error: unknown): string {
  const { name, message } = error as Error;
  // KMS sends no message with this error.
  if (name === 'InvalidCiphertextException') {
    return `${name}: The ciphertext is corrupted, or encryptionContext doesn't match the one used to encrypt it.`;
  }
  // CloudFormation limits the whole response to 4 KB.
  return `${name}: ${message}`.slice(0, 1000);
}
