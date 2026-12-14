import { createHash } from 'node:crypto';
import type { IDataObject } from 'n8n-workflow';
import { type MitchiCall, MitchiError } from './rest';

const providerNames: Record<string, string> = {
	bluesky: 'Bluesky',
	facebook: 'Facebook',
	instagram: 'Instagram',
	'instagram-standalone': 'Instagram',
	linkedin: 'LinkedIn',
	slack: 'Slack',
	telegram: 'Telegram',
	threads: 'Threads',
	x: 'X',
};

export function supportedChannel(channel: IDataObject): boolean {
	return (
		channel.state === 'connected' &&
		!channel.simulation &&
		Object.hasOwn(providerNames, String(channel.provider))
	);
}

export function channelLabel(channel: IDataObject): string {
	return `${channel.name} (${providerNames[String(channel.provider)]})`;
}

function entityId(value: string, label: string): string {
	if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new MitchiError(`Enter a valid ${label}.`);
	return value;
}

function revision(value: number) {
	if (!Number.isSafeInteger(value) || value < 1)
		throw new MitchiError('Enter the reviewed post revision.');
	return value;
}

function intent(reference: string): string {
	if (!reference || reference.length > 500)
		throw new MitchiError('Map a stable source reference of up to 500 characters.');
	return 'n8n_' + createHash('sha256').update(reference).digest('hex');
}

async function list(call: MitchiCall, tool: string, filter: IDataObject): Promise<IDataObject[]> {
	const items: IDataObject[] = [];
	const seen = new Set<string>();
	let cursor: string | undefined;
	for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
		const page = await call(tool, { ...filter, limit: 100, ...(cursor && { cursor }) });
		if (!Array.isArray(page.items))
			throw new MitchiError('Mitchi returned an incomplete list.', 'INVALID_RESPONSE');
		items.push(...(page.items as IDataObject[]));
		if (!page.nextCursor) return items;
		if (typeof page.nextCursor !== 'string' || seen.has(page.nextCursor)) break;
		cursor = page.nextCursor;
		seen.add(cursor);
	}
	throw new MitchiError(
		'The Mitchi list exceeded this operation’s pagination limit.',
		'PAGINATION_LIMIT',
	);
}

export async function listChannels(call: MitchiCall): Promise<IDataObject[]> {
	return (await list(call, 'list_channels', {})).filter(supportedChannel);
}

export function getChannel(call: MitchiCall, channelId: string): Promise<IDataObject> {
	return call('get_channel', { channelId: entityId(channelId, 'channel ID') }).then((channel) => {
		if (!supportedChannel(channel))
			throw new MitchiError('Choose a connected channel that supports this operation.');
		return channel;
	});
}

interface DraftInput {
	sourceReference: string;
	channelIds: string[];
	caption: string;
	title: string;
	imageId: string;
}

export async function createDraft(call: MitchiCall, input: DraftInput): Promise<IDataObject> {
	if (!input.caption || input.caption.length > 20000)
		throw new MitchiError('Enter a caption of up to 20,000 characters.');
	if (input.title.length > 200)
		throw new MitchiError('Use up to 200 characters for the internal title.');
	const channelIds = [...new Set(input.channelIds)].sort();
	if (!channelIds.length || channelIds.length > 30)
		throw new MitchiError('Choose between 1 and 30 channels.');
	channelIds.forEach((id) => entityId(id, 'channel ID'));
	const requested = new Set(channelIds);
	const channels = (await listChannels(call)).filter((channel) =>
		requested.has(String(channel.id)),
	);
	if (channels.length !== channelIds.length)
		throw new MitchiError('Choose connected channels that support this operation.');
	const instagram = channels.some(({ provider }) => String(provider).startsWith('instagram'));
	if (input.imageId) {
		const media = await call('get_media', { mediaId: entityId(input.imageId, 'media ID') });
		const types = instagram ? ['image/jpeg'] : ['image/jpeg', 'image/png', 'image/webp'];
		if (media.state !== 'ready' || !types.includes(String(media.contentType))) {
			throw new MitchiError(
				'Choose a ready JPEG for Instagram or a ready JPEG, PNG or WebP for other supported channels.',
			);
		}
	}
	const targets = channels
		.sort((a, b) => String(a.id).localeCompare(String(b.id)))
		.map((channel) => {
			const provider = String(channel.provider);
			const settings = { provider } as IDataObject;
			if (provider === 'facebook' || provider.startsWith('instagram')) settings.placement = 'feed';
			if (provider === 'linkedin') settings.visibility = 'public';
			return { channelId: channel.id, settings };
		});
	return call('create_draft', {
		idempotencyKey: intent(input.sourceReference),
		body: {
			title: input.title,
			sharedContent: {
				segments: [
					{ text: input.caption, media: input.imageId ? [{ mediaId: input.imageId }] : [] },
				],
			},
			targets,
		},
	});
}

interface PostInput {
	postId: string;
	expectedRevision: number;
	sourceReference: string;
}

export async function validateDraft(call: MitchiCall, input: PostInput): Promise<IDataObject> {
	const postId = entityId(input.postId, 'post ID');
	const expectedRevision = revision(input.expectedRevision);
	return call('validate_draft', {
		postId,
		idempotencyKey: intent(input.sourceReference) + '_validate',
		body: { expectedRevision },
	});
}

interface ScheduleInput extends PostInput {
	validationToken: string;
	at: string;
	timeZone: string;
}

export async function schedulePost(call: MitchiCall, input: ScheduleInput): Promise<IDataObject> {
	const postId = entityId(input.postId, 'post ID');
	const expectedRevision = revision(input.expectedRevision);
	const validationToken = entityId(input.validationToken, 'validation token');
	if (
		!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(input.at) ||
		!Number.isFinite(Date.parse(input.at))
	) {
		throw new MitchiError('Enter a scheduled date and time with a numeric offset or Z.');
	}
	if (!validTimeZone(input.timeZone))
		throw new MitchiError('Enter an IANA time zone such as Africa/Cairo.');
	const receipt = await call('submit_post', {
		postId,
		idempotencyKey: intent(input.sourceReference) + '_schedule',
		body: {
			mode: 'schedule',
			expectedRevision,
			validationToken,
			schedule: { at: input.at, timeZone: input.timeZone },
		},
	});
	return checkReceipt(receipt, postId, expectedRevision);
}

function validTimeZone(timeZone: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone });
		return true;
	} catch {
		return false;
	}
}

function checkReceipt(receipt: IDataObject, postId: string, expectedRevision: number): IDataObject {
	if (
		receipt.postId !== postId ||
		receipt.postRevision !== expectedRevision ||
		!Array.isArray(receipt.deliveryIds) ||
		!receipt.deliveryIds.length
	) {
		throw new MitchiError(
			'Check the post’s delivery status before repeating this step.',
			'UNKNOWN_OUTCOME',
		);
	}
	return receipt;
}

export async function postStatus(call: MitchiCall, id: string): Promise<IDataObject> {
	const postId = entityId(id, 'post ID');
	const [post, deliveries] = await Promise.all([
		call('get_draft', { postId }),
		list(call, 'list_deliveries', { postId }),
	]);
	return { post, deliveries };
}
