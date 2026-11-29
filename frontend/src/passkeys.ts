type CredentialDescriptor = {
  id: string
  type: 'public-key'
  transports?: string[]
}

export type PasskeyRegistrationOptions = {
  challenge: string
  rp: { id: string; name: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>
  excludeCredentials?: CredentialDescriptor[]
  authenticatorSelection?: Record<string, unknown>
  attestation?: string
  timeout?: number
}

export type PasskeyRequestOptions = {
  challenge: string
  rpId: string
  allowCredentials?: CredentialDescriptor[]
  userVerification?: string
  timeout?: number
}

function decodeBase64url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function encodeBase64url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function toJson(credential: PublicKeyCredential): Record<string, unknown> {
  if (typeof credential.toJSON === 'function') return credential.toJSON() as Record<string, unknown>
  const response = credential.response as AuthenticatorAttestationResponse | AuthenticatorAssertionResponse
  const base = {
    id: credential.id,
    rawId: encodeBase64url(credential.rawId),
    type: credential.type,
  }
  if ('attestationObject' in response) {
    return {
      ...base,
      response: {
        attestationObject: encodeBase64url(response.attestationObject),
        clientDataJSON: encodeBase64url(response.clientDataJSON),
        transports: 'getTransports' in response ? response.getTransports() : [],
      },
    }
  }
  return {
    ...base,
    response: {
      authenticatorData: encodeBase64url(response.authenticatorData),
      clientDataJSON: encodeBase64url(response.clientDataJSON),
      signature: encodeBase64url(response.signature),
      userHandle: response.userHandle ? encodeBase64url(response.userHandle) : null,
    },
  }
}

export function supportsPasskeys(): boolean {
  return typeof window !== 'undefined' && Boolean(window.PublicKeyCredential && navigator.credentials)
}

export async function createPasskey(options: PasskeyRegistrationOptions): Promise<{
  challenge: string
  credential: Record<string, unknown>
}> {
  if (!supportsPasskeys()) throw new Error('Этот браузер не поддерживает ключи доступа.')
  const publicKey = {
    ...options,
    challenge: decodeBase64url(options.challenge),
    user: { ...options.user, id: decodeBase64url(options.user.id) },
    excludeCredentials: (options.excludeCredentials ?? []).map((item) => ({
      ...item,
      id: decodeBase64url(item.id),
    })),
  }
  const credential = await navigator.credentials.create({
    publicKey: publicKey as unknown as PublicKeyCredentialCreationOptions,
  })
  if (!credential) throw new Error('Создание ключа отменено.')
  return { challenge: options.challenge, credential: toJson(credential as PublicKeyCredential) }
}

export async function getPasskey(options: PasskeyRequestOptions): Promise<{
  challenge: string
  credential: Record<string, unknown>
}> {
  if (!supportsPasskeys()) throw new Error('Этот браузер не поддерживает ключи доступа.')
  const publicKey = {
    ...options,
    challenge: decodeBase64url(options.challenge),
    allowCredentials: (options.allowCredentials ?? []).map((item) => ({
      ...item,
      id: decodeBase64url(item.id),
    })),
  }
  const credential = await navigator.credentials.get({
    publicKey: publicKey as unknown as PublicKeyCredentialRequestOptions,
  })
  if (!credential) throw new Error('Вход по ключу отменён.')
  return { challenge: options.challenge, credential: toJson(credential as PublicKeyCredential) }
}
