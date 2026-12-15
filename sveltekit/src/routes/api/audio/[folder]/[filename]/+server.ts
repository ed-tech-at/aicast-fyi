import { error } from '@sveltejs/kit';
import fs from 'fs';
import path from 'path';
import { Readable } from 'node:stream';

export async function GET({ params }) {
    const { folder, filename } = params;
    const audioRoot = path.resolve('data/audio');
    const filePath = path.resolve(audioRoot, folder, filename);
    if (!filePath.startsWith(`${audioRoot}${path.sep}`)) {
        throw error(400, 'Invalid audio path');
    }

    // console.log('accessing ', filePath);

    // Überprüfen, ob die Datei existiert
    if (!fs.existsSync(filePath)) {
        throw error(404, 'File not found');
    }

    const extension = path.extname(filename).toLowerCase();
    const contentType = ({
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.m4a': 'audio/mp4',
        '.aac': 'audio/aac',
        '.ogg': 'audio/ogg',
        '.webm': 'audio/webm',
    } as Record<string, string>)[extension] ?? 'application/octet-stream';

    return new Response(Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream<Uint8Array>, {
        headers: {
            'Content-Type': contentType,
            'Content-Disposition': `inline; filename="${filename}"`, // Optional
            'Cache-Control': 'public, max-age=2592000' // Cache for 30 days (30 * 24 * 60 * 60 seconds)
        }
    });
}
