declare module 'node-vibrant/node' {
    export class Vibrant {
        constructor(source: string | Buffer, opts?: any);
        getPalette(): Promise<any>;
    }
}

declare module 'mammoth' {
    export function extractRawText(input: { buffer: Buffer }): Promise<{ value: string; messages: any[] }>;
}
