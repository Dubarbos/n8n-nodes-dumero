import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';

// Função de tratamento com a sua lista estrita de 7 formatos oficiais
function processarTelefone(telefoneBruto: string, ddiPadrao: string, formatosSelecionados: string[]) {
	if (!telefoneBruto) return null;

	// 1. Limpa deixando apenas os dígitos
	let numeros = telefoneBruto.toString().replace(/\D/g, '');
	if (numeros.length === 0) return null;

	// 2. Garante o DDI se o número vier apenas com DDD + Telefone (10 ou 11 dígitos)
	if (numeros.length === 10 || numeros.length === 11) {
		numeros = ddiPadrao + numeros;
	}

	// Separando as partes para montar as máscaras humanas
	const ddi = ddiPadrao;
	const corpo = numeros.startsWith(ddi) ? numeros.slice(ddi.length) : numeros;
	const ddd = corpo.slice(0, 2);
	const numClean = corpo.slice(2);

	let numDash = numClean;

	// Aplica o traço se for 8 ou 9 dígitos no número local
	if (numClean.length === 9) {
		numDash = `${numClean.slice(0, 5)}-${numClean.slice(5)}`;
	} else if (numClean.length === 8) {
		numDash = `${numClean.slice(0, 4)}-${numClean.slice(4)}`;
	}

	// Mapeamento exato dos 7 formatos que você escolheu
	const mapeamentoFormatos: Record<string, string> = {
		raw: numeros,                                               // 5511999999999
		e164: '+' + numeros,                                        // +5511999999999
		rfc3966: 'tel:+' + numeros,                                 // tel:+5511999999999
		international: `+${ddi} (${ddd}) ${numDash}`,               // +55 (11) 99999-9999
		national: `(${ddd}) ${numDash}`,                            // (11) 99999-9999
		whatsapp_id_c: numeros + '@c.us',                           // 5511999999999@c.us
		whatsapp_id_ci: numeros + '@s.whatsapp.net',                 // 5511999999999@s.whatsapp.net
	};

	// Filtra e devolve apenas o que foi selecionado na interface do n8n
	const resultado: Record<string, string> = {};
	for (const formato of formatosSelecionados) {
		if (mapeamentoFormatos[formato] !== undefined) {
			resultado[formato] = mapeamentoFormatos[formato];
		}
	}

	return resultado;
}

export class Dumero implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Dumero',
		name: 'dumero',
		icon: 'file:dumero.svg',
		group: ['transform'],
		version: 1,
		description: 'Limpa e padroniza números de telefone nos formatos essenciais de mercado',
		defaults: {
			name: 'Dumero',
		},
		inputs: ['main'],
		outputs: ['main'],
		properties: [
			{
				displayName: 'Modo de Operação',
				name: 'operationMode',
				type: 'options',
				options: [
					{ name: 'Manual (Selecionar campo específico)', value: 'manual' },
					{ name: 'Auto-Scan (Procurar campos de telefone no JSON)', value: 'autoScan' },
				],
				default: 'manual',
			},
			{
				displayName: 'Campo do Telefone',
				name: 'phoneNumber',
				type: 'string',
				default: '',
				displayOptions: {
					show: { operationMode: ['manual'] },
				},
				placeholder: 'Ex: {{ $json.telefone }}',
				required: true,
			},
			{
				displayName: 'DDI Padrão',
				name: 'defaultDDI',
				type: 'string',
				default: '55',
				placeholder: 'Ex: 55',
				required: true,
			},
			{
				displayName: 'Formatos de Saída',
				name: 'outputFormats',
				type: 'multiOptions',
				options: [
					{ name: 'Raw (Ex: 5511999999999)', value: 'raw' },
					{ name: 'Padrão E.164 (Ex: +5511999999999)', value: 'e164' },
					{ name: 'RFC 3966 (Ex: tel:+5511999999999)', value: 'rfc3966' },
					{ name: 'Formato Internacional (Ex: +55 (11) 99999-9999)', value: 'international' },
					{ name: 'Formato Nacional (Ex: (11) 99999-9999)', value: 'national' },
					{ name: 'WhatsApp ID C (Ex: 5511999999999@c.us)', value: 'whatsapp_id_c' },
					{ name: 'WhatsApp ID CI (Ex: 5511999999999@s.whatsapp.net)', value: 'whatsapp_id_ci' },
				],
				default: ['raw'],
				required: true,
				description: 'Escolha as conversões que deseja gerar na saída do nó',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const mode = this.getNodeParameter('operationMode', 0) as string;
		const ddiPadrao = (this.getNodeParameter('defaultDDI', 0) as string).replace(/\D/g, '');
		const formatos = this.getNodeParameter('outputFormats', 0) as string[];

		// DICIONÁRIO EXPANDIDO: Agora pega abreviações, erros comuns e termos em português/inglês
		const palavrasChave = [
			'phone', 'telefone', 'whatsapp', 'celular', 'tel', 'mobile', 
			'phon', 'wpp', 'whats', 'num', 'numero', 'número', 'contato', 'contact'
		];

		for (let i = 0; i < items.length; i++) {
			try {
				let novoJson = { ...items[i].json };

				if (mode === 'manual') {
					const phoneRaw = this.getNodeParameter('phoneNumber', i) as string;
					const resultado = processarTelefone(phoneRaw, ddiPadrao, formatos);
					if (resultado) {
						novoJson['phone_conversions'] = resultado;
					}
				} else {
					// Segurança extra: Extrai as chaves em uma lista estática antes de rodar o loop
					const chavesOriginais = Object.keys(novoJson);
					
					for (const chave of chavesOriginais) {
						const chaveMinuscula = chave.toLowerCase();
						const encontrouPalavraChave = palavrasChave.some(p => chaveMinuscula.includes(p));

						if (encontrouPalavraChave && (typeof novoJson[chave] === 'string' || typeof novoJson[chave] === 'number')) {
							const resultadoScan = processarTelefone(novoJson[chave] as string, ddiPadrao, formatos);
							if (resultadoScan) {
								novoJson[`${chave}_conversions`] = resultadoScan;
							}
						}
					}
				}

				returnData.push({
					json: novoJson,
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ 
						json: { ...items[i].json, error: error.message }, 
						pairedItem: { item: i } 
					});
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}
}