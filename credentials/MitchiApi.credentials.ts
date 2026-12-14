import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { endpoint } from '../nodes/Mitchi/rest';

export class MitchiApi implements ICredentialType {
	name = 'mitchiApi';
	displayName = 'Mitchi API';
	icon = {
		light: 'file:../nodes/Mitchi/mitchi.svg',
		dark: 'file:../nodes/Mitchi/mitchi.svg',
	} as const;
	documentationUrl = 'https://github.com/mitchiapp/n8n-nodes-mitchi#connect';
	properties: INodeProperties[] = [
		{
			displayName: 'Workspace REST Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Create a REST key in Mitchi under Account → API & MCP',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey.trim()}}' } },
	};
	test: ICredentialTestRequest = {
		request: {
			url: `${endpoint}/channels`,
			method: 'GET',
			qs: { limit: 1 },
			json: true,
			disableFollowRedirect: true,
		},
	};
}
