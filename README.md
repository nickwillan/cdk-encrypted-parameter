# CDK Encrypted Parameter

[![npm version](https://img.shields.io/npm/v/cdk-encrypted-parameter?logo=npm)](https://www.npmjs.com/package/cdk-encrypted-parameter)
[![npm downloads](https://img.shields.io/npm/dm/cdk-encrypted-parameter)](https://www.npmjs.com/package/cdk-encrypted-parameter)
[![release](https://github.com/nickwillan/cdk-encrypted-parameter/actions/workflows/release.yml/badge.svg)](https://github.com/nickwillan/cdk-encrypted-parameter/actions/workflows/release.yml)
[![License: Apache-2.0](https://img.shields.io/npm/l/cdk-encrypted-parameter)](LICENSE)

`cdk-encrypted-parameter` is an AWS CDK construct that creates an SSM Parameter Store `SecureString` parameter from a value that you encrypted with AWS KMS.

You commit the encrypted value to your repository, and the construct decrypts and stores it during deployment. Changes to secrets go through pull requests, and a new environment works as soon as it's deployed. CloudFormation can't create `SecureString` parameters by itself, so the construct creates, updates, and deletes the parameter for you.

To store the value in AWS Secrets Manager instead, use [cdk-encrypted-secret](https://github.com/nickwillan/cdk-encrypted-secret).

## Table of contents

- [Installation](#installation)
- [Encrypt a value](#encrypt-a-value)
- [Usage](#usage)
- [Read the value](#read-the-value)
- [Configuration options](#configuration-options)
- [How it works](#how-it-works)
- [Parameter Store or Secrets Manager?](#parameter-store-or-secrets-manager)
- [FAQs](#faqs)
- [Contributing](#contributing)

## Installation

```bash
npm install cdk-encrypted-parameter
```

The package requires `aws-cdk-lib` 2.279.0 or later and `constructs` 10.5.0 or later, which your CDK app already provides.

## Encrypt a value

You need a symmetric KMS key that exists before you deploy, and that the account you deploy to can use to decrypt.

1. Save the value in a file outside your repository, for example `~/my-value`. Make sure that the file doesn't end with a line break, because the line break would become part of the value. The value can be up to 4,096 bytes of UTF-8 text. It can't contain `{{` and `}}`, which Parameter Store reserves for references to other parameters.

2. Encrypt the file:

   ```bash
   aws kms encrypt \
   --key-id arn:aws:kms:us-west-2:012345678901:key/483291fd-92ad-4dde-af8b-e4203b013258 \
   --plaintext fileb://~/my-value \
   --encryption-context app=my-app,stage=prod,parameter=api-token \
   --query CiphertextBlob --output text
   ```

3. Delete the file:

   ```bash
   rm ~/my-value
   ```

The [encryption context](https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html) is optional but recommended. KMS decrypts the value only if the context matches exactly, which stops a ciphertext from being used for a different parameter or environment by mistake. The context is not secret, so don't put sensitive data in it.

## Usage

Pass the ciphertext, the key ARN, and the same encryption context to the construct:

```typescript
import { EncryptedParameter } from 'cdk-encrypted-parameter';

const apiToken = new EncryptedParameter(this, 'ApiToken', {
  parameterName: '/my-app/prod/api-token',
  ciphertextBlob: 'AQICAHhFR8...',
  keyId: 'arn:aws:kms:us-west-2:012345678901:key/483291fd-92ad-4dde-af8b-e4203b013258',
  encryptionContext: { app: 'my-app', stage: 'prod', parameter: 'api-token' },
});
```

To change the value, encrypt the new one and replace `ciphertextBlob`.

## Read the value

`apiToken.parameter` is a standard CDK [IStringParameter](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ssm.IStringParameter.html).

**In a Lambda function**, pass the name and read the value at runtime:

```typescript
myFunction.addEnvironment('API_TOKEN_PARAMETER', apiToken.parameter.parameterName);
apiToken.parameter.grantRead(myFunction);
```

```typescript
const { Parameter } = await new SSMClient({}).send(
  new GetParameterCommand({ Name: process.env.API_TOKEN_PARAMETER, WithDecryption: true }),
);
```

**In an Amazon ECS container**, ECS reads the value when the task starts:

```typescript
taskDefinition.addContainer('App', {
  image,
  secrets: { API_TOKEN: ecs.Secret.fromSsmParameter(apiToken.parameter) },
});
```

`parameter.stringValue` is a CloudFormation `ssm-secure` dynamic reference. It works only in the [few resource properties that support it](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/dynamic-references-ssm-secure-strings.html). Lambda environment variables don't.

Resources that use the parameter's name or ARN wait until the value is stored. To make any other resource wait, depend on the construct:

```typescript
myResource.node.addDependency(apiToken);
```

## Configuration options

| Property            | Required | Description                                                                                                                                                        |
| ------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `parameterName`     | Yes      | The name of the parameter. A name that contains `/` must start with `/`. It can't contain CDK tokens.                                                              |
| `ciphertextBlob`    | Yes      | The base64-encoded ciphertext. The plaintext must be UTF-8 text, so base64-encode binary values before you encrypt them.                                           |
| `keyId`             | Yes      | The ARN of the KMS key that encrypted the ciphertext. The key can be in a different region from the stack. Alias ARNs aren't supported.                             |
| `encryptionContext` | No       | The encryption context that was used to encrypt the ciphertext.                                                                                                    |
| `description`       | No       | A description of the parameter.                                                                                                                                    |
| `encryptionKey`     | No       | The KMS key that Parameter Store uses to encrypt the stored value. Defaults to the AWS managed key, `alias/aws/ssm`.                                               |
| `removalPolicy`     | No       | What happens to the parameter when you remove or rename it, or delete the stack. Defaults to `RemovalPolicy.DESTROY`.                                              |
| `logRetentionDays`  | No       | How long to keep the logs of the Lambda function. Defaults to `RetentionDays.ONE_WEEK`.                                                                            |

For the full API, see the [API reference](API.md).

## How it works

The construct creates a Lambda function and a CloudFormation custom resource that the function handles. During a deployment, the function decrypts the ciphertext and stores the value in a standard-tier parameter. If that fails, the deployment fails and CloudFormation rolls back.

Each `EncryptedParameter` has its own function and role. The role can decrypt with only that KMS key, and can manage only that parameter.

- **Existing parameters are never taken over.** If the name is already in use, the deployment fails and the existing parameter isn't changed.
- **Updates overwrite manual changes.** CloudFormation doesn't detect a value that was changed outside the stack. The next change to the construct's properties overwrites it.
- **Renaming creates a new parameter.** The old one is deleted after the rest of the update succeeds.
- **Deletion is immediate.** Parameter Store has no recovery period. To keep the parameter, set `removalPolicy` to `RemovalPolicy.RETAIN`.

The function adds a `cdk-encrypted-parameter:request-id` tag to the parameter when it creates it, to recognize its own work if a request is retried.

### Change the KMS key

When you change `keyId`, keep the old key enabled, and keep the function's access to it, until the stack update finishes. If another resource fails during the update, CloudFormation rolls back by decrypting the old ciphertext with the old key. If that fails, the stack ends up in the `UPDATE_ROLLBACK_FAILED` state.

To recover, restore access to the old key and continue the rollback:

```bash
aws cloudformation continue-update-rollback --stack-name my-stack
```

If you can't restore access, skip the custom resource. Its type is `Custom::EncryptedParameter`, and the stack events show its logical ID:

```bash
aws cloudformation continue-update-rollback --stack-name my-stack \
--resources-to-skip MyCustomResourceLogicalId
```

CloudFormation doesn't restore the old value of a skipped resource, so check the parameter afterwards. Before your next update, make sure that the ciphertext and `keyId` in your template work.

## Parameter Store or Secrets Manager?

|                          | `cdk-encrypted-parameter` | `cdk-encrypted-secret`       |
| ------------------------ | ------------------------- | ---------------------------- |
| Stores the value in      | SSM Parameter Store       | Secrets Manager              |
| Storage cost             | None for standard tier    | Monthly charge per secret    |
| Built-in rotation        | No                        | Yes                          |
| Cross-region replication | No                        | Yes                          |
| Recovery after deletion  | No                        | Yes, for 7 to 30 days        |

## FAQs

1.  **Why does my deployment fail?**

    The stack event shows the reason. The most common ones are:

    - `AccessDeniedException`: the function's role can't use the KMS key. Check the key policy, especially if the key is in another account.
    - `InvalidCiphertextException`: `encryptionContext` doesn't match the one used to encrypt the value, or the ciphertext is incomplete.
    - `ParameterAlreadyExists`: something else created a parameter with this name. Choose another name, or delete the existing parameter first.

2.  **Why do I get `ParameterAlreadyExists` after I move the construct or change its ID?**

    CloudFormation treats it as a new resource and creates it before it deletes the old one, so both need the same name at once. Change the name in the same deployment, or remove the construct in one deployment and add it back in the next.

3.  **What happens to the ciphertext in my Git history?**

    It stays there. Anyone who has your repository and permission to decrypt with the KMS key can read every value you ever committed, including old ones. Limit who has `kms:Decrypt` on the key, and rotate a secret at its source, not only in the repository.

4.  **Is the value ever logged or sent anywhere else?**

    No. It's decrypted in a Lambda function in your account and sent only to Parameter Store. It doesn't appear in the CloudFormation template, the stack events, or the logs. If Parameter Store quotes the value in an error message, the function removes it.

## Contributing

I :heart: contributions!

Please refer to the [Contributing Guide](CONTRIBUTING.md). To report a security problem, see the [Security Policy](SECURITY.md).
