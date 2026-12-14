import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';

export const endpoint = 'https://publisher.mitchi.app/v1';
export const credentialType = 'mitchiApi';

export type MitchiCall = (operation: string, input?: IDataObject) => Promise<IDataObject>;

export class MitchiError extends Error {
	constructor(
		message: string,
		public readonly code = 'INVALID_INPUT',
	) {
		super(message);
	}
}

const routes: Record<string, [NonNullable<IHttpRequestOptions['method']>, string]> = {
	list_channels: ['GET', '/channels'],
	get_channel: ['GET', '/channels/{channelId}'],
	get_media: ['GET', '/media/{mediaId}'],
	create_draft: ['POST', '/posts'],
	get_draft: ['GET', '/posts/{postId}'],
	validate_draft: ['POST', '/posts/{postId}/validate'],
	submit_post: ['POST', '/posts/{postId}/submit'],
	list_deliveries: ['GET', '/deliveries'],
};

export function restRequest(operation: string, input: IDataObject = {}): IHttpRequestOptions {
	if (!Object.hasOwn(routes, operation))
		throw new MitchiError('Choose a supported Mitchi operation.');
	const [method, path] = routes[operation];
	const { body, idempotencyKey, ...params } = input;
	const resourcePath = path.replace(/\{(\w+)}/g, (_, field: string) => {
		const id = params[field];
		if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
			throw new MitchiError('Enter a valid Mitchi resource ID.');
		}
		delete params[field];
		return id;
	});
	return {
		method,
		url: endpoint + resourcePath,
		disableFollowRedirect: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		json: true,
		timeout: 15000,
		headers: {
			Accept: 'application/json',
			...(idempotencyKey && { 'Idempotency-Key': String(idempotencyKey) }),
		},
		...(Object.keys(params).length ? { qs: params } : {}),
		...(body ? { body } : {}),
	};
}

const busy = 'Mitchi is busy. Allow time for its request limit to reset.';
const unconfirmed =
	'Mitchi could not confirm this request. Use the same source reference when repeating a write.';
const messages: Record<string, string> = {
	INSUFFICIENT_SCOPE: 'The Mitchi credential is missing the permission for this operation.',
	IDEMPOTENCY_CONFLICT:
		'This source reference was already used with different inputs. Check the original post.',
	REVISION_CONFLICT: 'The post changed. Review and approve its current revision in Mitchi.',
	STALE_REVISION: 'The post changed. Review and approve its current revision in Mitchi.',
	VALIDATION_EXPIRED:
		'Validation expired. Check the delivery status before creating a new scheduling intent.',
	NOT_FOUND: 'Mitchi could not find this resource in the connected workspace.',
	RATE_LIMIT: busy,
	RATE_LIMITED: busy,
	INVALID_INPUT: 'Mitchi rejected the input. Check the workspace, channel and post fields.',
};

function object(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

export async function callRest(
	request: (options: IHttpRequestOptions) => Promise<unknown>,
	operation: string,
	input?: IDataObject,
): Promise<IDataObject> {
	const options = restRequest(operation, input);
	const response = object(
		await Promise.resolve()
			.then(() => request(options))
			.catch(() => undefined),
	);
	const status = response?.statusCode;
	const body = object(response?.body);
	if (
		typeof status !== 'number' ||
		!Number.isInteger(status) ||
		status < 200 ||
		(status >= 300 && status < 400) ||
		status >= 500
	) {
		throw new MitchiError(unconfirmed, 'UNKNOWN_OUTCOME');
	}
	if (status === 401)
		throw new MitchiError('Reconnect with a valid REST key from Mitchi.', 'UNAUTHORIZED');
	if (status === 429) throw new MitchiError(busy, 'RATE_LIMIT');
	if (status >= 400) {
		const rawCode = body?.code;
		const code =
			typeof rawCode === 'string' && Object.hasOwn(messages, rawCode) ? rawCode : 'MITCHI_ERROR';
		throw new MitchiError(
			messages[code] ??
				'Mitchi could not process the request. Check the input and workspace permissions.',
			code,
		);
	}
	if (!body) throw new MitchiError('Mitchi returned an incomplete response.', 'INVALID_RESPONSE');
	return body as IDataObject;
}
