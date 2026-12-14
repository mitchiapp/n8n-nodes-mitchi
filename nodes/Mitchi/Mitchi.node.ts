import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { callRest, credentialType, MitchiError } from './rest';
import {
	channelLabel,
	createDraft,
	getChannel,
	listChannels,
	postStatus,
	schedulePost,
	validateDraft,
} from './operations';

export class Mitchi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Mitchi',
		name: 'mitchi',
		icon: { light: 'file:mitchi.svg', dark: 'file:mitchi.svg' },
		usableAsTool: undefined,
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Work with channels, drafts and scheduled posts in Mitchi',
		defaults: { name: 'Mitchi' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: credentialType, required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				default: 'channel',
				options: [
					{ name: 'Channel', value: 'channel' },
					{ name: 'Post', value: 'post' },
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['channel'] } },
				default: 'listChannels',
				options: [
					{
						name: 'Get',
						value: 'getChannel',
						action: 'Get a channel',
						description: 'Look up a connected channel by ID',
					},
					{
						name: 'List',
						value: 'listChannels',
						action: 'List channels',
						description: 'List supported connected channels',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['post'] } },
				default: 'postStatus',
				options: [
					{
						name: 'Create Draft',
						value: 'createDraft',
						action: 'Create a draft',
						description: 'Save an unpublished draft',
					},
					{
						name: 'Get Status',
						value: 'postStatus',
						action: 'Get post status',
						description: 'Read a post and its deliveries',
					},
					{
						name: 'Schedule',
						value: 'schedulePost',
						action: 'Schedule a post',
						description: 'Schedule a reviewed and validated draft revision',
					},
					{
						name: 'Validate Draft',
						value: 'validateDraft',
						action: 'Validate a draft',
						description: 'Check an exact draft revision',
					},
				],
			},
			{
				displayName: 'Channel ID',
				name: 'channelId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { operation: ['getChannel'] } },
				description: 'The ID from List Channels',
			},
			{
				displayName: 'Channel Names or IDs',
				name: 'channelIds',
				type: 'multiOptions',
				required: true,
				default: [],
				typeOptions: { loadOptionsMethod: 'getChannels' },
				displayOptions: { show: { operation: ['createDraft'] } },
				description:
					'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Caption',
				name: 'caption',
				type: 'string',
				required: true,
				default: '',
				typeOptions: { rows: 4 },
				displayOptions: { show: { operation: ['createDraft'] } },
			},
			{
				displayName: 'Internal Title',
				name: 'title',
				type: 'string',
				default: '',
				displayOptions: { show: { operation: ['createDraft'] } },
			},
			{
				displayName: 'Image ID',
				name: 'imageId',
				type: 'string',
				default: '',
				displayOptions: { show: { operation: ['createDraft'] } },
				description:
					'Optional ready image ID from the Mitchi media library. Instagram requires a JPEG when scheduling.',
			},
			{
				displayName: 'Source Reference',
				name: 'sourceReference',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { operation: ['createDraft', 'validateDraft', 'schedulePost'] } },
				description:
					'Stable source record ID, prefixed with the name of the source. Use the same value when replaying the same action.',
			},
			{
				displayName: 'Post ID',
				name: 'postId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { operation: ['validateDraft', 'schedulePost', 'postStatus'] } },
			},
			{
				displayName: 'Expected Revision',
				name: 'expectedRevision',
				type: 'number',
				required: true,
				default: 1,
				typeOptions: { minValue: 1, numberPrecision: 0 },
				displayOptions: { show: { operation: ['validateDraft', 'schedulePost'] } },
				description: 'Revision of the exact draft the workflow is approved to use',
			},
			{
				displayName: 'Validation Token',
				name: 'validationToken',
				type: 'string',
				required: true,
				default: '',
				typeOptions: { password: true },
				displayOptions: { show: { operation: ['schedulePost'] } },
				description: 'Map the short-lived validation token from Validate Draft',
			},
			{
				displayName: 'Scheduled At',
				name: 'scheduledAt',
				type: 'string',
				required: true,
				default: '',
				placeholder: '2030-01-15T10:00:00+02:00',
				displayOptions: { show: { operation: ['schedulePost'] } },
				description:
					'ISO 8601 timestamp including Z or a UTC offset that matches the selected time zone',
			},
			{
				displayName: 'Time Zone',
				name: 'timeZone',
				type: 'string',
				required: true,
				default: 'UTC',
				placeholder: 'Africa/Cairo',
				displayOptions: { show: { operation: ['schedulePost'] } },
				description: 'IANA time zone for the scheduled timestamp',
			},
		],
	};

	methods = {
		loadOptions: {
			async getChannels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channels = await listChannels((tool, args) =>
					callRest(
						(request) =>
							this.helpers.httpRequestWithAuthentication.call(this, credentialType, request),
						tool,
						args,
					),
				);
				return channels
					.map((channel) => ({
						name: `${channelLabel(channel)} · ${String(channel.id).slice(-6)}`,
						value: String(channel.id),
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const output: INodeExecutionData[] = [];
		for (const [itemIndex] of this.getInputData().entries()) {
			const string = (field: string) => String(this.getNodeParameter(field, itemIndex, '')).trim();
			const call = (tool: string, args?: IDataObject) =>
				callRest(
					(request) =>
						this.helpers.httpRequestWithAuthentication.call(this, credentialType, request),
					tool,
					args,
				);
			try {
				let json: IDataObject;
				switch (string('operation')) {
					case 'listChannels':
						json = { items: await listChannels(call) };
						break;
					case 'getChannel':
						json = await getChannel(call, string('channelId'));
						break;
					case 'createDraft': {
						const ids = this.getNodeParameter('channelIds', itemIndex);
						const channelIds = (Array.isArray(ids) ? ids.map(String) : String(ids).split(','))
							.map((id) => id.trim())
							.filter(Boolean);
						json = await createDraft(call, {
							channelIds,
							sourceReference: string('sourceReference'),
							caption: string('caption'),
							title: string('title'),
							imageId: string('imageId'),
						});
						break;
					}
					case 'validateDraft':
						json = await validateDraft(call, {
							postId: string('postId'),
							sourceReference: string('sourceReference'),
							expectedRevision: Number(this.getNodeParameter('expectedRevision', itemIndex)),
						});
						break;
					case 'schedulePost':
						json = await schedulePost(call, {
							postId: string('postId'),
							sourceReference: string('sourceReference'),
							expectedRevision: Number(this.getNodeParameter('expectedRevision', itemIndex)),
							validationToken: string('validationToken'),
							at: string('scheduledAt'),
							timeZone: string('timeZone'),
						});
						break;
					case 'postStatus':
						json = await postStatus(call, string('postId'));
						break;
					default:
						throw new NodeOperationError(this.getNode(), 'Choose a Mitchi operation.', {
							itemIndex,
						});
				}
				output.push({ json, pairedItem: { item: itemIndex } });
			} catch (error) {
				const message =
					error instanceof MitchiError || error instanceof NodeOperationError
						? error.message
						: 'Check the Mitchi connection and input fields.';
				if (!this.continueOnFail())
					throw new NodeOperationError(this.getNode(), message, { itemIndex });
				output.push({ json: { error: message }, pairedItem: { item: itemIndex } });
			}
		}
		return [output];
	}
}
