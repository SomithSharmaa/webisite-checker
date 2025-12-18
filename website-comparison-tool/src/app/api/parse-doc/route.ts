import { NextResponse } from 'next/server';
import mammoth from 'mammoth';

export async function POST(req: Request) {
    try {
        const formData = await req.formData();
        const file = formData.get('file') as File;

        if (!file) {
            return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
        }

        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);

        const result = await mammoth.extractRawText({ buffer });
        const text = result.value; // The raw text
        const messages = result.messages; // Any warnings

        return NextResponse.json({ text, messages });
    } catch (error: any) {
        console.error('Doc Parsing Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to parse document' }, { status: 500 });
    }
}
