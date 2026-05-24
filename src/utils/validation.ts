import { WebviewMessage } from '../models/types';

type ValidationResult =
  | { valid: true; message: WebviewMessage }
  | { valid: false; reason: string };

type MessageRecord = Record<string, unknown>;

type StringResult =
  | { valid: true; value: string }
  | { valid: false; reason: string };

type OptionalStringResult =
  | { valid: true; value?: string }
  | { valid: false; reason: string };

type NumberResult =
  | { valid: true; value: number }
  | { valid: false; reason: string };

type PayloadResult =
  | { valid: true; payload?: MessageRecord }
  | { valid: false; reason: string };

const MAX_LENGTHS = {
  query: 500,
  packageId: 256,
  title: 256,
  version: 128,
  description: 4000,
  author: 256,
  publisher: 256,
  extensionName: 256,
  country: 32,
  bcVersion: 32,
  feedId: 128,
  feedUrl: 2048,
  url: 2048,
} as const;

const KNOWN_MESSAGE_TYPES: ReadonlySet<WebviewMessage['type']> = new Set([
  'search',
  'getPackageDetail',
  'install',
  'installAllCore',
  'openExternal',
  'versionChanged',
  'feedChanged',
  'refresh',
  'ready',
  'setupProject',
  'checkUpdates',
  'updatePackage',
  'updateAll',
]);

function isRecord(value: unknown): value is MessageRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateRequiredPayload(message: MessageRecord, type: string): PayloadResult {
  const payload = message.payload;
  if (!isRecord(payload)) {
    return { valid: false, reason: `Message "${type}" requires an object payload.` };
  }
  return { valid: true, payload };
}

function validateOptionalPayload(message: MessageRecord, type: string): PayloadResult {
  const payload = message.payload;
  if (payload === undefined) {
    return { valid: true };
  }
  if (!isRecord(payload)) {
    return { valid: false, reason: `Message "${type}" payload must be an object when provided.` };
  }
  return { valid: true, payload };
}

function validateString(
  value: unknown,
  field: string,
  maxLength: number,
  allowEmpty = false,
): StringResult {
  if (typeof value !== 'string') {
    return { valid: false, reason: `Field "${field}" must be a string.` };
  }

  const sanitized = value.trim();
  if (!allowEmpty && sanitized.length === 0) {
    return { valid: false, reason: `Field "${field}" cannot be empty.` };
  }

  if (sanitized.length > maxLength) {
    return { valid: false, reason: `Field "${field}" exceeds the maximum length of ${maxLength}.` };
  }

  return { valid: true, value: sanitized };
}

function validateOptionalString(
  value: unknown,
  field: string,
  maxLength: number,
): OptionalStringResult {
  if (value === undefined) {
    return { valid: true };
  }

  const result = validateString(value, field, maxLength, true);
  if (!result.valid) {
    return result;
  }

  return result.value.length === 0
    ? { valid: true }
    : { valid: true, value: result.value };
}

function validateStringArray(
  value: unknown,
  field: string,
  maxItems: number,
  maxItemLength: number,
): { valid: true; value: string[] } | { valid: false; reason: string } {
  if (!Array.isArray(value)) {
    return { valid: false, reason: `Field "${field}" must be an array.` };
  }

  if (value.length > maxItems) {
    return { valid: false, reason: `Field "${field}" exceeds the maximum item count of ${maxItems}.` };
  }

  const sanitized: string[] = [];
  for (let index = 0; index < value.length; index++) {
    const result = validateString(value[index], `${field}[${index}]`, maxItemLength);
    if (!result.valid) {
      return result;
    }
    sanitized.push(result.value);
  }

  return { valid: true, value: sanitized };
}

function validateInteger(
  value: unknown,
  field: string,
  min: number,
  max: number,
): NumberResult {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return { valid: false, reason: `Field "${field}" must be an integer.` };
  }

  if (value < min || value > max) {
    return { valid: false, reason: `Field "${field}" must be between ${min} and ${max}.` };
  }

  return { valid: true, value };
}

function validateHttpsUrl(value: unknown, field: string): StringResult {
  const urlResult = validateString(value, field, MAX_LENGTHS.url);
  if (!urlResult.valid) {
    return urlResult;
  }

  try {
    const url = new URL(urlResult.value);
    if (url.protocol !== 'https:') {
      return { valid: false, reason: `Field "${field}" must use the https: protocol.` };
    }
    return { valid: true, value: url.toString() };
  } catch {
    return { valid: false, reason: `Field "${field}" must be a valid URL.` };
  }
}

function validateType(message: MessageRecord): StringResult {
  return validateString(message.type, 'type', 64);
}

export function validateWebviewMessage(raw: unknown): ValidationResult {
  if (!isRecord(raw)) {
    return { valid: false, reason: 'Message must be an object.' };
  }

  const typeResult = validateType(raw);
  if (!typeResult.valid) {
    return typeResult;
  }

  const type = typeResult.value as WebviewMessage['type'];
  if (!KNOWN_MESSAGE_TYPES.has(type)) {
    return { valid: false, reason: `Unknown message type: ${type}.` };
  }

  switch (type) {
    case 'ready':
    case 'refresh':
    case 'checkUpdates':
    case 'updateAll':
      return { valid: true, message: { type } };

    case 'search': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const query = validateString(payload.query, 'payload.query', MAX_LENGTHS.query, true);
      const skip = validateInteger(payload.skip, 'payload.skip', 0, 100000);
      const take = validateInteger(payload.take, 'payload.take', 1, 1000);
      const publisher = validateOptionalString(payload.publisher, 'payload.publisher', MAX_LENGTHS.publisher);
      const extensionName = validateOptionalString(payload.extensionName, 'payload.extensionName', MAX_LENGTHS.extensionName);
      const country = validateOptionalString(payload.country, 'payload.country', MAX_LENGTHS.country);
      const bcVersion = validateOptionalString(payload.bcVersion, 'payload.bcVersion', MAX_LENGTHS.bcVersion);

      if (!query.valid) {
        return query;
      }
      if (!skip.valid) {
        return skip;
      }
      if (!take.valid) {
        return take;
      }
      if (!publisher.valid) {
        return publisher;
      }
      if (!extensionName.valid) {
        return extensionName;
      }
      if (!country.valid) {
        return country;
      }
      if (!bcVersion.valid) {
        return bcVersion;
      }

      return {
        valid: true,
        message: {
          type,
          payload: {
            query: query.value,
            skip: skip.value,
            take: take.value,
            ...(publisher.value !== undefined ? { publisher: publisher.value } : {}),
            ...(extensionName.value !== undefined ? { extensionName: extensionName.value } : {}),
            ...(country.value !== undefined ? { country: country.value } : {}),
            ...(bcVersion.value !== undefined ? { bcVersion: bcVersion.value } : {}),
          },
        },
      };
    }

    case 'getPackageDetail': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const packageId = validateString(payload.packageId, 'payload.packageId', MAX_LENGTHS.packageId);
      const title = validateOptionalString(payload.title, 'payload.title', MAX_LENGTHS.title);
      const version = validateOptionalString(payload.version, 'payload.version', MAX_LENGTHS.version);
      const description = validateOptionalString(payload.description, 'payload.description', MAX_LENGTHS.description);
      const authors = payload.authors === undefined
        ? { valid: true as const, value: undefined }
        : validateStringArray(payload.authors, 'payload.authors', 50, MAX_LENGTHS.author);

      if (!packageId.valid) {
        return packageId;
      }
      if (!title.valid) {
        return title;
      }
      if (!version.valid) {
        return version;
      }
      if (!description.valid) {
        return description;
      }
      if (!authors.valid) {
        return authors;
      }

      return {
        valid: true,
        message: {
          type,
          payload: {
            packageId: packageId.value,
            ...(title.value !== undefined ? { title: title.value } : {}),
            ...(version.value !== undefined ? { version: version.value } : {}),
            ...(description.value !== undefined ? { description: description.value } : {}),
            ...(authors.value !== undefined ? { authors: authors.value } : {}),
          },
        },
      };
    }

    case 'install':
    case 'updatePackage': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const packageId = validateString(payload.packageId, 'payload.packageId', MAX_LENGTHS.packageId);
      const version = validateString(payload.version, 'payload.version', MAX_LENGTHS.version);
      if (!packageId.valid) {
        return packageId;
      }
      if (!version.valid) {
        return version;
      }

      return {
        valid: true,
        message: {
          type,
          payload: { packageId: packageId.value, version: version.value },
        },
      };
    }

    case 'installAllCore': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const bcVersion = validateOptionalString(payload.bcVersion, 'payload.bcVersion', MAX_LENGTHS.bcVersion);
      const country = validateOptionalString(payload.country, 'payload.country', MAX_LENGTHS.country);
      if (!bcVersion.valid) {
        return bcVersion;
      }
      if (!country.valid) {
        return country;
      }

      return {
        valid: true,
        message: {
          type,
          payload: {
            ...(bcVersion.value !== undefined ? { bcVersion: bcVersion.value } : {}),
            ...(country.value !== undefined ? { country: country.value } : {}),
          },
        },
      };
    }

    case 'openExternal': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const url = validateHttpsUrl(payload.url, 'payload.url');
      if (!url.valid) {
        return url;
      }

      return {
        valid: true,
        message: { type, payload: { url: url.value } },
      };
    }

    case 'versionChanged': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const bcVersion = validateString(payload.bcVersion, 'payload.bcVersion', MAX_LENGTHS.bcVersion);
      if (!bcVersion.valid) {
        return bcVersion;
      }

      return {
        valid: true,
        message: { type, payload: { bcVersion: bcVersion.value } },
      };
    }

    case 'feedChanged': {
      const payloadResult = validateRequiredPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      const payload = payloadResult.payload;
      if (!payload) {
        return { valid: false, reason: `Message "${type}" requires an object payload.` };
      }

      const feedId = validateString(payload.feedId, 'payload.feedId', MAX_LENGTHS.feedId);
      const feedUrl = validateOptionalString(payload.feedUrl, 'payload.feedUrl', MAX_LENGTHS.feedUrl);
      if (!feedId.valid) {
        return feedId;
      }
      if (!feedUrl.valid) {
        return feedUrl;
      }

      return {
        valid: true,
        message: {
          type,
          payload: {
            feedId: feedId.value,
            ...(feedUrl.value !== undefined ? { feedUrl: feedUrl.value } : {}),
          },
        },
      };
    }

    case 'setupProject': {
      const payloadResult = validateOptionalPayload(raw, type);
      if (!payloadResult.valid) {
        return payloadResult;
      }
      if (!payloadResult.payload) {
        return { valid: true, message: { type } };
      }

      const bcVersion = validateOptionalString(payloadResult.payload.bcVersion, 'payload.bcVersion', MAX_LENGTHS.bcVersion);
      const country = validateOptionalString(payloadResult.payload.country, 'payload.country', MAX_LENGTHS.country);
      if (!bcVersion.valid) {
        return bcVersion;
      }
      if (!country.valid) {
        return country;
      }

      return {
        valid: true,
        message: {
          type,
          payload: {
            ...(bcVersion.value !== undefined ? { bcVersion: bcVersion.value } : {}),
            ...(country.value !== undefined ? { country: country.value } : {}),
          },
        },
      };
    }

    default:
      return { valid: false, reason: `Unhandled message type: ${type}.` };
  }
}
