import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { ArnFormat, CustomResource, Duration, RemovalPolicy, Stack, Token } from 'aws-cdk-lib';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import type { IKey } from 'aws-cdk-lib/aws-kms';
import { Architecture, Code, Function as LambdaFunction, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { type IStringParameter, StringParameter } from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';

const KMS_KEY_ARN = /^arn:[^:]+:kms:[^:]+:\d{12}:key\/.+$/;
const PARAMETER_NAME = /^([\w.-]+|(\/[\w.-]+)+)$/;

/**
 * Properties for the EncryptedParameter construct.
 */
export interface EncryptedParameterProps {
  /**
   * The name of the parameter to create. A name that contains `/` must also start with `/`.
   *
   * The name must be known at synthesis, so it can't contain tokens. The deployment fails if a parameter with this
   * name already exists. Changing the name creates a new parameter and then deletes the old one.
   */
  readonly parameterName: string;

  /**
   * The base64-encoded KMS ciphertext to decrypt and store in the parameter. The plaintext must be UTF-8 text.
   */
  readonly ciphertextBlob: string;

  /**
   * The ARN of the KMS key that encrypted the ciphertext. Alias ARNs are not supported, because IAM policies
   * can't grant access to a key through its alias.
   */
  readonly keyId: string;

  /**
   * The encryption context that was used to encrypt the ciphertext. KMS refuses to decrypt unless it matches
   * exactly, which stops a ciphertext from being used for a different parameter or environment.
   *
   * The encryption context is not secret. It appears in the CloudFormation template and in CloudTrail.
   *
   * @default - no encryption context
   */
  readonly encryptionContext?: { [key: string]: string };

  /**
   * A description of the parameter. Don't put sensitive data in it.
   *
   * @default - no description
   */
  readonly description?: string;

  /**
   * The KMS key that Parameter Store uses to encrypt the stored value. This is separate from `keyId`, which is
   * used only to decrypt the ciphertext during deployment.
   *
   * @default - the AWS managed key for Parameter Store, `alias/aws/ssm`
   */
  readonly encryptionKey?: IKey;

  /**
   * What happens to the parameter when it is removed from the stack, renamed, or the stack is deleted.
   *
   * @default RemovalPolicy.DESTROY
   */
  readonly removalPolicy?: RemovalPolicy;

  /**
   * How long to keep the logs of the Lambda function that decrypts the ciphertext.
   *
   * @default RetentionDays.ONE_WEEK
   */
  readonly logRetentionDays?: RetentionDays;
}

/**
 * Decrypts a KMS ciphertext during deployment and stores the plaintext in an SSM SecureString parameter.
 *
 * The deployment fails if the ciphertext can't be decrypted or stored.
 */
export class EncryptedParameter extends Construct {
  /**
   * The SecureString parameter that holds the decrypted value.
   *
   * Resources that use its name or ARN wait until the value is stored.
   */
  public readonly parameter: IStringParameter;

  constructor(scope: Construct, id: string, props: EncryptedParameterProps) {
    super(scope, id);

    const { parameterName } = props;
    if (Token.isUnresolved(parameterName) || !PARAMETER_NAME.test(parameterName)) {
      throw new Error(
        `Invalid parameterName: expected a literal name such as 'my-name' or '/my/name', got '${parameterName}'.`,
      );
    }
    if (!Token.isUnresolved(props.keyId) && !KMS_KEY_ARN.test(props.keyId)) {
      throw new Error(
        `Invalid keyId: expected a KMS key ARN (arn:aws:kms:<region>:<account>:key/<id>), got '${props.keyId}'.`,
      );
    }
    if (!props.ciphertextBlob.trim()) {
      throw new Error('ciphertextBlob cannot be empty');
    }

    // The name is part of every logical ID, so a rename replaces the function and role too. The old role must
    // outlive the update, because only it has permission to delete the old parameter.
    const resources = new Construct(
      this,
      `Name${createHash('sha256').update(parameterName).digest('hex').slice(0, 8)}`,
    );

    const logGroup = new LogGroup(resources, 'DecryptFunctionLogGroup', {
      removalPolicy: RemovalPolicy.DESTROY,
      retention: props.logRetentionDays ?? RetentionDays.ONE_WEEK,
    });

    // The default role can create log groups. Lambda writes its last logs after CloudFormation deletes the log group,
    // and with that permission it would create the group again, with no retention period.
    const role = new Role(resources, 'DecryptFunctionRole', {
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    });
    logGroup.grantWrite(role);

    // Each EncryptedParameter has its own function, so that its role can't reach the keys and parameters of others.
    const decryptFunction = new LambdaFunction(resources, 'DecryptFunction', {
      description: 'Decrypts a KMS ciphertext and stores the value in SSM Parameter Store',
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      code: Code.fromAsset(path.join(__dirname, 'lambda')),
      handler: 'index.handler',
      memorySize: 256,
      timeout: Duration.minutes(2),
      logGroup,
      role,
    });

    decryptFunction.addToRolePolicy(new PolicyStatement({ actions: ['kms:Decrypt'], resources: [props.keyId] }));
    decryptFunction.addToRolePolicy(
      new PolicyStatement({
        actions: [
          'ssm:PutParameter',
          'ssm:DeleteParameter',
          // The function tags what it creates, to recognize its own parameter when a request is retried.
          'ssm:AddTagsToResource',
          'ssm:ListTagsForResource',
        ],
        resources: [
          Stack.of(this).formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: parameterName.replace(/^\//, ''),
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
          }),
        ],
      }),
    );

    // Parameter Store uses the caller's permissions on a customer managed key to encrypt a standard parameter.
    props.encryptionKey?.grant(decryptFunction, 'kms:Encrypt');

    const storedParameter = new CustomResource(resources, 'DecryptedValue', {
      resourceType: 'Custom::EncryptedParameter',
      serviceToken: decryptFunction.functionArn,
      // Without this, CloudFormation waits an hour if the function can't respond at all.
      serviceTimeout: Duration.minutes(5),
      removalPolicy: props.removalPolicy ?? RemovalPolicy.DESTROY,
      properties: {
        ParameterName: parameterName,
        KeyId: props.keyId,
        CiphertextBlob: props.ciphertextBlob,
        EncryptionContext: props.encryptionContext,
        Description: props.description,
        EncryptionKeyId: props.encryptionKey?.keyArn,
      },
    });

    this.parameter = StringParameter.fromSecureStringParameterAttributes(this, 'Parameter', {
      // The physical ID is the name. Referring to it makes consumers wait for the custom resource.
      parameterName: storedParameter.ref,
      simpleName: !parameterName.startsWith('/'),
      encryptionKey: props.encryptionKey,
    });
  }
}
