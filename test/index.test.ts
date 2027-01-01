import { App, Aws, CfnParameter, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Key } from 'aws-cdk-lib/aws-kms';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { CfnTopic } from 'aws-cdk-lib/aws-sns';
import { EncryptedParameter, type EncryptedParameterProps } from '../src/index';

const KEY_ID = 'arn:aws:kms:us-west-2:012345678901:key/483291fd-92ad-4dde-af8b-e4203b013258';
const OTHER_KEY_ID = 'arn:aws:kms:eu-west-1:012345678901:key/11111111-92ad-4dde-af8b-e4203b013258';
const PROPS: EncryptedParameterProps = { parameterName: '/my-app/token', ciphertextBlob: 'Zm9vYmFy', keyId: KEY_ID };
const SSM_ACTIONS = ['ssm:PutParameter', 'ssm:DeleteParameter', 'ssm:AddTagsToResource', 'ssm:ListTagsForResource'];

let stack: Stack;

beforeEach(() => {
  stack = new Stack(new App(), 'Stack', { env: { region: 'us-west-2', account: '012345678901' } });
});

/** The policy statements of every role policy in the stack, one entry per policy. */
function rolePolicies(): any[][] {
  return Object.values(Template.fromStack(stack).findResources('AWS::IAM::Policy')).map(
    (policy) => policy.Properties.PolicyDocument.Statement,
  );
}

function parameterArn(path: string) {
  return { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, `:ssm:us-west-2:012345678901:parameter/${path}`]] };
}

function customResourceId(): string {
  return Object.keys(Template.fromStack(stack).findResources('Custom::EncryptedParameter'))[0];
}

it('creates a custom resource that is handled by the decrypt function', () => {
  new EncryptedParameter(stack, 'MyConstruct', PROPS);

  const template = Template.fromStack(stack);
  template.resourceCountIs('AWS::Lambda::Function', 1);
  template.hasResourceProperties('AWS::Lambda::Function', { Handler: 'index.handler', Runtime: 'nodejs26.x' });
  template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });

  const [functionId] = Object.keys(template.findResources('AWS::Lambda::Function'));
  template.hasResource('Custom::EncryptedParameter', {
    DeletionPolicy: 'Delete',
    Properties: {
      ServiceToken: { 'Fn::GetAtt': [functionId, 'Arn'] },
      ServiceTimeout: '300',
      ParameterName: '/my-app/token',
      KeyId: KEY_ID,
      CiphertextBlob: 'Zm9vYmFy',
      EncryptionContext: Match.absent(),
      Description: Match.absent(),
      EncryptionKeyId: Match.absent(),
    },
  });
});

it('passes the optional settings on', () => {
  new EncryptedParameter(stack, 'MyConstruct', {
    ...PROPS,
    encryptionContext: { app: 'web', stage: 'prod' },
    description: 'ABCD',
    encryptionKey: Key.fromKeyArn(stack, 'MyKey', OTHER_KEY_ID),
    logRetentionDays: RetentionDays.TWO_WEEKS,
  });

  const template = Template.fromStack(stack);
  template.hasResourceProperties('Custom::EncryptedParameter', {
    EncryptionContext: { app: 'web', stage: 'prod' },
    Description: 'ABCD',
    EncryptionKeyId: OTHER_KEY_ID,
  });
  template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
});

it('keeps the parameter when the removal policy is RETAIN', () => {
  new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, removalPolicy: RemovalPolicy.RETAIN });

  Template.fromStack(stack).hasResource('Custom::EncryptedParameter', {
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
  });
});

it('gives each role access to only its own key and parameter', () => {
  new EncryptedParameter(stack, 'First', PROPS);
  new EncryptedParameter(stack, 'Second', { ...PROPS, parameterName: 'simple', keyId: OTHER_KEY_ID });

  const logGroupIds = Object.keys(Template.fromStack(stack).findResources('AWS::Logs::LogGroup'));
  const expected = (path: string, keyId: string, logGroupId: string) => [
    {
      Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
      Effect: 'Allow',
      Resource: { 'Fn::GetAtt': [logGroupId, 'Arn'] },
    },
    { Action: 'kms:Decrypt', Effect: 'Allow', Resource: keyId },
    { Action: SSM_ACTIONS, Effect: 'Allow', Resource: parameterArn(path) },
  ];
  expect(rolePolicies()).toEqual([
    expected('my-app/token', KEY_ID, logGroupIds[0]),
    expected('simple', OTHER_KEY_ID, logGroupIds[1]),
  ]);
});

it('has no managed policies, which would let Lambda create the log group again after it is deleted', () => {
  new EncryptedParameter(stack, 'MyConstruct', PROPS);

  Template.fromStack(stack).hasResourceProperties('AWS::IAM::Role', { ManagedPolicyArns: Match.absent() });
});

it.each([
  ['created in the stack', () => new Key(stack, 'MyKey')],
  ['imported', () => Key.fromKeyArn(stack, 'MyKey', OTHER_KEY_ID)],
])('grants use of the encryption key when it is %s', (_, createKey) => {
  const encryptionKey = createKey();
  new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, encryptionKey });

  expect(rolePolicies()[0]).toContainEqual({
    Action: 'kms:Encrypt',
    Effect: 'Allow',
    Resource: stack.resolve(encryptionKey.keyArn),
  });
});

it('replaces every resource on a rename, so that the old role can delete the old parameter', () => {
  const logicalIds = (parameterName: string) => {
    const renamed = new Stack(new App(), 'Stack');
    new EncryptedParameter(renamed, 'MyConstruct', { ...PROPS, parameterName });
    return Object.keys(Template.fromStack(renamed).toJSON().Resources);
  };

  const before = logicalIds('/my-app/token');
  expect(before).toHaveLength(5);
  expect(logicalIds('/my-app/token')).toEqual(before);
  expect(logicalIds('/my-app--token').filter((id) => before.includes(id))).toEqual([]);
});

it.each([
  ['/my-app/token', ':parameter'],
  ['simple', ':parameter/'],
])('exposes %s as a parameter that waits for the decrypted value', (parameterName, arnEnd) => {
  const { parameter } = new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, parameterName });
  new CfnTopic(stack, 'Topic', { displayName: parameter.parameterName });

  Template.fromStack(stack).hasResourceProperties('AWS::SNS::Topic', { DisplayName: { Ref: customResourceId() } });
  expect(stack.resolve(parameter.parameterArn)).toEqual({
    'Fn::Join': [
      '',
      ['arn:', { Ref: 'AWS::Partition' }, `:ssm:us-west-2:012345678901${arnEnd}`, { Ref: customResourceId() }],
    ],
  });
});

it('grants read access to the parameter and its encryption key', () => {
  const encryptionKey = Key.fromKeyArn(stack, 'MyKey', OTHER_KEY_ID);
  const { parameter } = new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, encryptionKey });
  const role = new Role(stack, 'Reader', { assumedBy: new ServicePrincipal('lambda.amazonaws.com') });
  parameter.grantRead(role);

  const statements = rolePolicies().flat();
  expect(statements).toContainEqual({ Action: 'kms:Decrypt', Effect: 'Allow', Resource: OTHER_KEY_ID });
  expect(statements).toContainEqual({
    Action: expect.arrayContaining(['ssm:GetParameter']),
    Effect: 'Allow',
    Resource: stack.resolve(parameter.parameterArn),
  });
});

it('makes resources that depend on the construct wait for the decrypted value', () => {
  const encryptedParameter = new EncryptedParameter(stack, 'MyConstruct', PROPS);
  new CfnTopic(stack, 'Topic').node.addDependency(encryptedParameter);

  Template.fromStack(stack).hasResource('AWS::SNS::Topic', { DependsOn: Match.arrayWith([customResourceId()]) });
});

it.each(['', 'my-app/token', '/my-app/', '/my-app//token', 'my token', '/my-app/*', `/${Aws.REGION}/token`])(
  "rejects '%s' as parameterName",
  (parameterName) => {
    expect(() => new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, parameterName })).toThrow(
      'Invalid parameterName',
    );
  },
);

it.each([
  ['a value that is not an ARN', 'asdfasdf'],
  ['an ARN of another service', 'arn:aws:s3:::my-bucket'],
  ['an alias ARN', 'arn:aws:kms:us-west-2:012345678901:alias/my-key'],
])('rejects %s as keyId', (_, keyId) => {
  expect(() => new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, keyId })).toThrow('Invalid keyId');
});

it('accepts a keyId that is known only at deployment', () => {
  const keyId = new CfnParameter(stack, 'KeyArn').valueAsString;
  new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, keyId });

  Template.fromStack(stack).hasResourceProperties('Custom::EncryptedParameter', { KeyId: { Ref: 'KeyArn' } });
});

it('rejects an empty ciphertext', () => {
  expect(() => new EncryptedParameter(stack, 'MyConstruct', { ...PROPS, ciphertextBlob: ' ' })).toThrow(
    'ciphertextBlob cannot be empty',
  );
});
