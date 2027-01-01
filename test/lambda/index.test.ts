import { DecryptCommand, KMSClient } from '@aws-sdk/client-kms';
import {
  DeleteParameterCommand,
  ListTagsForResourceCommand,
  PutParameterCommand,
  type PutParameterCommandInput,
  SSMClient,
} from '@aws-sdk/client-ssm';
import { mockClient } from 'aws-sdk-client-mock';
import { type EncryptedParameterEvent, handler } from '../../src/lambda/index';

const SECRET = 'This is a secret';
const NAME = '/my-app/token';
const RESPONSE_URL = 'https://cloudformation.example.com/presigned';
const REQUEST_ID_TAG = 'cdk-encrypted-parameter:request-id';
const PROPERTIES = {
  ParameterName: NAME,
  KeyId: 'arn:aws:kms:eu-west-1:012345678901:key/483291fd-92ad-4dde-af8b-e4203b013258',
  CiphertextBlob: 'Y2lwaGVydGV4dA==',
};

const kmsMock = mockClient(KMSClient);
const ssmMock = mockClient(SSMClient);
let fetchMock: jest.SpyInstance;
let logs: jest.SpyInstance[];

beforeEach(() => {
  kmsMock.reset();
  ssmMock.reset();
  kmsMock.on(DecryptCommand).resolves({ Plaintext: Buffer.from(SECRET) });
  ssmMock.on(PutParameterCommand).resolves({});
  ssmMock.on(DeleteParameterCommand).resolves({});
  fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response());
  logs = [jest.spyOn(console, 'log').mockImplementation(), jest.spyOn(console, 'error').mockImplementation()];
  // Run retry delays immediately.
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: () => void) => {
    setImmediate(callback);
  }) as any);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function event(overrides: Partial<EncryptedParameterEvent> = {}): EncryptedParameterEvent {
  return {
    RequestType: 'Create',
    ResponseURL: RESPONSE_URL,
    StackId: 'stack-id',
    RequestId: 'request-id',
    LogicalResourceId: 'logical-id',
    ResourceProperties: PROPERTIES,
    ...overrides,
  };
}

function update(overrides: Partial<EncryptedParameterEvent> = {}): EncryptedParameterEvent {
  return event({ RequestType: 'Update', PhysicalResourceId: NAME, ...overrides });
}

function sentResponse(): any {
  return JSON.parse(fetchMock.mock.lastCall[1].body);
}

function puts(): PutParameterCommandInput[] {
  return ssmMock.commandCalls(PutParameterCommand).map((call) => call.args[0].input);
}

function awsError(name: string, message = 'not authorized'): Error {
  return Object.assign(new Error(message), { name });
}

describe('create', () => {
  it('stores the decrypted value without overwriting, then reports the name as the physical ID', async () => {
    await handler(event());

    expect(kmsMock.commandCalls(DecryptCommand)[0].args[0].input).toEqual({
      CiphertextBlob: Buffer.from('ciphertext'),
      KeyId: PROPERTIES.KeyId,
      EncryptionContext: undefined,
    });
    expect(puts()).toEqual([
      {
        Name: NAME,
        Value: SECRET,
        Type: 'SecureString',
        Tier: 'Standard',
        KeyId: 'alias/aws/ssm',
        Description: '',
        Overwrite: false,
        Tags: [{ Key: REQUEST_ID_TAG, Value: 'request-id' }],
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(RESPONSE_URL, expect.objectContaining({ method: 'PUT' }));
    expect(sentResponse()).toEqual({
      Status: 'SUCCESS',
      PhysicalResourceId: NAME,
      StackId: 'stack-id',
      RequestId: 'request-id',
      LogicalResourceId: 'logical-id',
    });
  });

  it.each([
    ['has no tags', undefined],
    ['was created by another request', [{ Key: REQUEST_ID_TAG, Value: 'other-request' }]],
    ['has the request ID in an unrelated tag', [{ Key: 'other', Value: 'request-id' }]],
  ])('fails when a parameter with the name exists and %s', async (_, TagList) => {
    ssmMock.on(PutParameterCommand).rejects(awsError('ParameterAlreadyExists', 'The parameter already exists.'));
    ssmMock.on(ListTagsForResourceCommand).resolves({ TagList });
    await handler(event());

    expect(puts()).toHaveLength(1);
    expect(sentResponse()).toMatchObject({
      Status: 'FAILED',
      Reason: 'ParameterAlreadyExists: The parameter already exists.',
    });
  });

  it('never deletes an existing parameter when CloudFormation rolls back a name conflict', async () => {
    ssmMock.on(PutParameterCommand).rejects(awsError('ParameterAlreadyExists'));
    ssmMock.on(ListTagsForResourceCommand).resolves({ TagList: [] });
    await handler(event());
    await handler(event({ RequestType: 'Delete', PhysicalResourceId: sentResponse().PhysicalResourceId }));

    expect(ssmMock.commandCalls(DeleteParameterCommand)).toHaveLength(0);
    expect(sentResponse().Status).toBe('SUCCESS');
  });

  it('succeeds when an earlier attempt at the same request created the parameter', async () => {
    ssmMock.on(PutParameterCommand).rejects(awsError('ParameterAlreadyExists'));
    ssmMock
      .on(ListTagsForResourceCommand, { ResourceType: 'Parameter', ResourceId: NAME })
      .resolves({ TagList: [{ Key: REQUEST_ID_TAG, Value: 'request-id' }] });
    await handler(event());

    expect(sentResponse()).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: NAME });
  });
});

describe('update', () => {
  it('overwrites the value', async () => {
    await handler(update());

    expect(puts()).toEqual([expect.objectContaining({ Name: NAME, Value: SECRET, Overwrite: true })]);
    // Parameter Store rejects tags on an overwrite.
    expect(puts()[0]).not.toHaveProperty('Tags');
    expect(sentResponse()).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: NAME });
  });

  it('keeps the physical ID when it fails, so that CloudFormation does not replace the parameter', async () => {
    ssmMock.on(PutParameterCommand).rejects('Error putting parameter');
    await handler(update());

    expect(sentResponse()).toMatchObject({
      Status: 'FAILED',
      Reason: 'Error: Error putting parameter',
      PhysicalResourceId: NAME,
    });
  });
});

describe('delete', () => {
  const deletion = event({ RequestType: 'Delete', PhysicalResourceId: NAME });

  it('deletes the parameter without decrypting anything', async () => {
    await handler(deletion);

    expect(ssmMock.commandCalls(DeleteParameterCommand)[0].args[0].input).toEqual({ Name: NAME });
    expect(kmsMock.calls()).toHaveLength(0);
    expect(sentResponse()).toMatchObject({ Status: 'SUCCESS', PhysicalResourceId: NAME });
  });

  it('succeeds when the parameter is already gone', async () => {
    ssmMock.on(DeleteParameterCommand).rejects(awsError('ParameterNotFound'));
    await handler(deletion);

    expect(sentResponse().Status).toBe('SUCCESS');
  });

  it('reports any other error as a failure', async () => {
    ssmMock.on(DeleteParameterCommand).rejects(awsError('InternalServerError', 'try later'));
    await handler(deletion);

    expect(sentResponse()).toMatchObject({ Status: 'FAILED', Reason: 'InternalServerError: try later' });
  });
});

it('uses the configured encryption key and description', async () => {
  const EncryptionKeyId = 'arn:aws:kms:us-west-2:012345678901:key/other';
  await handler(event({ ResourceProperties: { ...PROPERTIES, EncryptionKeyId, Description: 'ABCD' } }));

  expect(puts()[0]).toMatchObject({ KeyId: EncryptionKeyId, Description: 'ABCD' });
});

it('removes a leading byte order mark', async () => {
  kmsMock.on(DecryptCommand).resolves({ Plaintext: Buffer.from(`\uFEFF${SECRET}`) });
  await handler(event());

  expect(puts()[0].Value).toBe(SECRET);
});

it("calls KMS in the key's region", async () => {
  await handler(event());

  const client = kmsMock.commandCalls(DecryptCommand)[0].thisValue as KMSClient;
  expect(await client.config.region()).toBe('eu-west-1');
});

it('passes the encryption context to KMS', async () => {
  const EncryptionContext = { stage: 'prod' };
  await handler(event({ ResourceProperties: { ...PROPERTIES, EncryptionContext } }));

  expect(kmsMock.commandCalls(DecryptCommand)[0].args[0].input.EncryptionContext).toEqual(EncryptionContext);
});

it('reports a KMS error as a failure without retrying', async () => {
  kmsMock.on(DecryptCommand).rejects(awsError('InvalidCiphertextException', 'UnknownError'));
  await handler(event());

  expect(kmsMock.calls()).toHaveLength(1);
  expect(ssmMock.calls()).toHaveLength(0);
  expect(sentResponse().Status).toBe('FAILED');
  expect(sentResponse().Reason).toMatch(/^InvalidCiphertextException: .*encryptionContext doesn't match/);
});

it('retries while new permissions take effect', async () => {
  ssmMock.on(PutParameterCommand).rejectsOnce(awsError('AccessDeniedException')).resolves({});
  await handler(event());

  expect(puts()).toHaveLength(2);
  expect(sentResponse().Status).toBe('SUCCESS');
});

it('reports a failure when access stays denied', async () => {
  kmsMock.on(DecryptCommand).rejects(awsError('AccessDeniedException'));
  await handler(event());

  expect(kmsMock.calls()).toHaveLength(7);
  expect(sentResponse()).toMatchObject({ Status: 'FAILED', Reason: 'AccessDeniedException: not authorized' });
});

it.each([
  ['missing', undefined, 'The decrypted value is empty.'],
  ['empty', new Uint8Array(), 'The decrypted value is empty.'],
  ['only a byte order mark', new Uint8Array([0xef, 0xbb, 0xbf]), 'The decrypted value is empty.'],
  ['not UTF-8', new Uint8Array([0xff, 0xfe, 0x00, 0x80]), 'The decrypted value is not UTF-8 text.'],
])('fails instead of storing a value that is %s', async (_, Plaintext, reason) => {
  kmsMock.on(DecryptCommand).resolves({ Plaintext });
  await handler(event());

  expect(ssmMock.calls()).toHaveLength(0);
  expect(sentResponse().Status).toBe('FAILED');
  expect(sentResponse().Reason).toContain(reason);
});

it('retries when CloudFormation does not accept the response', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await handler(event());

  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('throws when the response can never be sent', async () => {
  fetchMock.mockRejectedValue(new Error('network down'));

  await expect(handler(event())).rejects.toThrow('network down');
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('never exposes the secret or the presigned URL, even when an error quotes the value', async () => {
  await handler(event());
  ssmMock.on(PutParameterCommand).rejects(awsError('ValidationException', `Value '${SECRET}' is not allowed`));
  await handler(event());

  expect(sentResponse().Reason).toBe("ValidationException: Value '[REDACTED]' is not allowed");
  const output = JSON.stringify(logs.map((log) => log.mock.calls));
  expect(output).toContain('[REDACTED]');
  expect(output).not.toContain(SECRET);
  expect(output).not.toContain(RESPONSE_URL);
});
