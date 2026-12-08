import { CognitoIdentityProviderClient, UpdateIdentityProviderCommand } from '@aws-sdk/client-cognito-identity-provider';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

// Lambda's Node.js runtime provides the AWS SDK clients for these two services.
const secrets = new SecretsManagerClient();
const cognito = new CognitoIdentityProviderClient();

/** Applies the active Google OAuth credentials to Cognito after a Secrets Manager edit. */
export async function handler() {
  const { SecretString } = await secrets.send(new GetSecretValueCommand({
    SecretId: process.env.GOOGLE_OAUTH_SECRET_ARN,
    VersionStage: 'AWSCURRENT',
  }));

  // An incomplete console edit must leave the provider's existing credentials in place.
  let credentials;
  try {
    credentials = JSON.parse(SecretString ?? '');
  } catch {
    throw new Error('The Google OAuth secret must contain a JSON object.');
  }
  const { clientId, clientSecret } = credentials ?? {};
  if (typeof clientId !== 'string' || !clientId.endsWith('.apps.googleusercontent.com')
    || typeof clientSecret !== 'string' || !clientSecret.trim()) {
    throw new Error('The Google OAuth secret requires a Google clientId and a non-empty clientSecret.');
  }

  // Send only the provider settings supported for Google and never log credential values.
  try {
    await cognito.send(new UpdateIdentityProviderCommand({
      UserPoolId: process.env.USER_POOL_ID,
      ProviderName: 'Google',
      ProviderDetails: {
        client_id: clientId,
        client_secret: clientSecret,
        authorize_scopes: process.env.GOOGLE_OAUTH_SCOPES ?? '',
      },
      AttributeMapping: { email: 'email' },
    }));
  } catch (error) {
    throw new Error(`Cognito rejected the Google OAuth update (${error instanceof Error ? error.name : 'Unknown error'}).`);
  }
}
