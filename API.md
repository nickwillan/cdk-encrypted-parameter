# API Reference <a name="API Reference" id="api-reference"></a>

## Constructs <a name="Constructs" id="Constructs"></a>

### EncryptedParameter <a name="EncryptedParameter" id="cdk-encrypted-parameter.EncryptedParameter"></a>

- *Implements:* constructs.IConstruct, constructs.IDependable

Decrypts a KMS ciphertext during deployment and stores the plaintext in an SSM SecureString parameter.

The deployment fails if the ciphertext can't be decrypted or stored.

#### Initializers <a name="Initializers" id="cdk-encrypted-parameter.EncryptedParameter.Initializer"></a>

```typescript
import { EncryptedParameter } from 'cdk-encrypted-parameter'

new EncryptedParameter(scope: Construct, id: string, props: EncryptedParameterProps)
```

| **Name** | **Type** | **Description** |
| --- | --- | --- |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.scope">scope</a></code> | <code>constructs.Construct</code> | *No description.* |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.id">id</a></code> | <code>string</code> | *No description.* |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.props">props</a></code> | <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps">EncryptedParameterProps</a></code> | *No description.* |

---

##### `scope`<sup>Required</sup> <a name="scope" id="cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.scope"></a>

- *Type:* constructs.Construct

---

##### `id`<sup>Required</sup> <a name="id" id="cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.id"></a>

- *Type:* string

---

##### `props`<sup>Required</sup> <a name="props" id="cdk-encrypted-parameter.EncryptedParameter.Initializer.parameter.props"></a>

- *Type:* <a href="#cdk-encrypted-parameter.EncryptedParameterProps">EncryptedParameterProps</a>

---

#### Methods <a name="Methods" id="Methods"></a>

| **Name** | **Description** |
| --- | --- |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.toString">toString</a></code> | Returns a string representation of this construct. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.with">with</a></code> | Applies one or more mixins to this construct. |

---

##### `toString` <a name="toString" id="cdk-encrypted-parameter.EncryptedParameter.toString"></a>

```typescript
public toString(): string
```

Returns a string representation of this construct.

##### `with` <a name="with" id="cdk-encrypted-parameter.EncryptedParameter.with"></a>

```typescript
public with(mixins: ...IMixin[]): IConstruct
```

Applies one or more mixins to this construct.

Mixins are applied in order. The list of constructs is captured at the
start of the call, so constructs added by a mixin will not be visited.
Use multiple `with()` calls if subsequent mixins should apply to added
constructs.

###### `mixins`<sup>Required</sup> <a name="mixins" id="cdk-encrypted-parameter.EncryptedParameter.with.parameter.mixins"></a>

- *Type:* ...constructs.IMixin[]

The mixins to apply.

---

#### Static Functions <a name="Static Functions" id="Static Functions"></a>

| **Name** | **Description** |
| --- | --- |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.isConstruct">isConstruct</a></code> | Checks if `x` is a construct. |

---

##### `isConstruct` <a name="isConstruct" id="cdk-encrypted-parameter.EncryptedParameter.isConstruct"></a>

```typescript
import { EncryptedParameter } from 'cdk-encrypted-parameter'

EncryptedParameter.isConstruct(x: any)
```

Checks if `x` is a construct.

Use this method instead of `instanceof` to properly detect `Construct`
instances, even when the construct library is symlinked.

Explanation: in JavaScript, multiple copies of the `constructs` library on
disk are seen as independent, completely different libraries. As a
consequence, the class `Construct` in each copy of the `constructs` library
is seen as a different class, and an instance of one class will not test as
`instanceof` the other class. `npm install` will not create installations
like this, but users may manually symlink construct libraries together or
use a monorepo tool: in those cases, multiple copies of the `constructs`
library can be accidentally installed, and `instanceof` will behave
unpredictably. It is safest to avoid using `instanceof`, and using
this type-testing method instead.

###### `x`<sup>Required</sup> <a name="x" id="cdk-encrypted-parameter.EncryptedParameter.isConstruct.parameter.x"></a>

- *Type:* any

Any object.

---

#### Properties <a name="Properties" id="Properties"></a>

| **Name** | **Type** | **Description** |
| --- | --- | --- |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.property.node">node</a></code> | <code>constructs.Node</code> | The tree node. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameter.property.parameter">parameter</a></code> | <code>aws-cdk-lib.aws_ssm.IStringParameter</code> | The SecureString parameter that holds the decrypted value. |

---

##### `node`<sup>Required</sup> <a name="node" id="cdk-encrypted-parameter.EncryptedParameter.property.node"></a>

```typescript
public readonly node: Node;
```

- *Type:* constructs.Node

The tree node.

---

##### `parameter`<sup>Required</sup> <a name="parameter" id="cdk-encrypted-parameter.EncryptedParameter.property.parameter"></a>

```typescript
public readonly parameter: IStringParameter;
```

- *Type:* aws-cdk-lib.aws_ssm.IStringParameter

The SecureString parameter that holds the decrypted value.

Resources that use its name or ARN wait until the value is stored.

---


## Structs <a name="Structs" id="Structs"></a>

### EncryptedParameterProps <a name="EncryptedParameterProps" id="cdk-encrypted-parameter.EncryptedParameterProps"></a>

Properties for the EncryptedParameter construct.

#### Initializer <a name="Initializer" id="cdk-encrypted-parameter.EncryptedParameterProps.Initializer"></a>

```typescript
import { EncryptedParameterProps } from 'cdk-encrypted-parameter'

const encryptedParameterProps: EncryptedParameterProps = { ... }
```

#### Properties <a name="Properties" id="Properties"></a>

| **Name** | **Type** | **Description** |
| --- | --- | --- |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.ciphertextBlob">ciphertextBlob</a></code> | <code>string</code> | The base64-encoded KMS ciphertext to decrypt and store in the parameter. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.keyId">keyId</a></code> | <code>string</code> | The ARN of the KMS key that encrypted the ciphertext. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.parameterName">parameterName</a></code> | <code>string</code> | The name of the parameter to create. A name that contains `/` must also start with `/`. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.description">description</a></code> | <code>string</code> | A description of the parameter. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.encryptionContext">encryptionContext</a></code> | <code>{[ key: string ]: string}</code> | The encryption context that was used to encrypt the ciphertext. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.encryptionKey">encryptionKey</a></code> | <code>aws-cdk-lib.aws_kms.IKey</code> | The KMS key that Parameter Store uses to encrypt the stored value. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.logRetentionDays">logRetentionDays</a></code> | <code>aws-cdk-lib.aws_logs.RetentionDays</code> | How long to keep the logs of the Lambda function that decrypts the ciphertext. |
| <code><a href="#cdk-encrypted-parameter.EncryptedParameterProps.property.removalPolicy">removalPolicy</a></code> | <code>aws-cdk-lib.RemovalPolicy</code> | What happens to the parameter when it is removed from the stack, renamed, or the stack is deleted. |

---

##### `ciphertextBlob`<sup>Required</sup> <a name="ciphertextBlob" id="cdk-encrypted-parameter.EncryptedParameterProps.property.ciphertextBlob"></a>

```typescript
public readonly ciphertextBlob: string;
```

- *Type:* string

The base64-encoded KMS ciphertext to decrypt and store in the parameter.

The plaintext must be UTF-8 text.

---

##### `keyId`<sup>Required</sup> <a name="keyId" id="cdk-encrypted-parameter.EncryptedParameterProps.property.keyId"></a>

```typescript
public readonly keyId: string;
```

- *Type:* string

The ARN of the KMS key that encrypted the ciphertext.

Alias ARNs are not supported, because IAM policies
can't grant access to a key through its alias.

---

##### `parameterName`<sup>Required</sup> <a name="parameterName" id="cdk-encrypted-parameter.EncryptedParameterProps.property.parameterName"></a>

```typescript
public readonly parameterName: string;
```

- *Type:* string

The name of the parameter to create. A name that contains `/` must also start with `/`.

The name must be known at synthesis, so it can't contain tokens. The deployment fails if a parameter with this
name already exists. Changing the name creates a new parameter and then deletes the old one.

---

##### `description`<sup>Optional</sup> <a name="description" id="cdk-encrypted-parameter.EncryptedParameterProps.property.description"></a>

```typescript
public readonly description: string;
```

- *Type:* string
- *Default:* no description

A description of the parameter.

Don't put sensitive data in it.

---

##### `encryptionContext`<sup>Optional</sup> <a name="encryptionContext" id="cdk-encrypted-parameter.EncryptedParameterProps.property.encryptionContext"></a>

```typescript
public readonly encryptionContext: {[ key: string ]: string};
```

- *Type:* {[ key: string ]: string}
- *Default:* no encryption context

The encryption context that was used to encrypt the ciphertext.

KMS refuses to decrypt unless it matches
exactly, which stops a ciphertext from being used for a different parameter or environment.

The encryption context is not secret. It appears in the CloudFormation template and in CloudTrail.

---

##### `encryptionKey`<sup>Optional</sup> <a name="encryptionKey" id="cdk-encrypted-parameter.EncryptedParameterProps.property.encryptionKey"></a>

```typescript
public readonly encryptionKey: IKey;
```

- *Type:* aws-cdk-lib.aws_kms.IKey
- *Default:* the AWS managed key for Parameter Store, `alias/aws/ssm`

The KMS key that Parameter Store uses to encrypt the stored value.

This is separate from `keyId`, which is
used only to decrypt the ciphertext during deployment.

---

##### `logRetentionDays`<sup>Optional</sup> <a name="logRetentionDays" id="cdk-encrypted-parameter.EncryptedParameterProps.property.logRetentionDays"></a>

```typescript
public readonly logRetentionDays: RetentionDays;
```

- *Type:* aws-cdk-lib.aws_logs.RetentionDays
- *Default:* RetentionDays.ONE_WEEK

How long to keep the logs of the Lambda function that decrypts the ciphertext.

---

##### `removalPolicy`<sup>Optional</sup> <a name="removalPolicy" id="cdk-encrypted-parameter.EncryptedParameterProps.property.removalPolicy"></a>

```typescript
public readonly removalPolicy: RemovalPolicy;
```

- *Type:* aws-cdk-lib.RemovalPolicy
- *Default:* RemovalPolicy.DESTROY

What happens to the parameter when it is removed from the stack, renamed, or the stack is deleted.

---



