import path from 'path';
import fs from 'fs';
import { debuglog } from 'util';

const debug = debuglog('app');

// --- 1. Parse Command Line Arguments ---
// process.argv[0] = node executable path
// process.argv[1] = path to your script (main.js)
// process.argv[2] = first argument (videoId)
// process.argv[3] = second argument (resolution)
const videoId = process.argv[2];
const resolution = process.argv[3];

if (!videoId || !resolution) {
    console.error("Usage: node main.js <videoId> <resolution>");
    console.error("Example: node main.js 8d2c749ecf62db18ff13b11da9116c97 1280x720");
    process.exit(1);
}

const downloadDir = './downloads';

const resp = await fetch(`https://rutube.ru/api/play/options/${videoId}/?no_404=true&referer=https%3A%2F%2Frutube.ru`);
if (!resp.ok) {
    console.error(`Failed to fetch video data. Status: ${resp.status} ${resp.statusText}`);
    console.log("Are you sure the video ID is correct?");
    process.exit(1);
}
const json = await resp.json();

const url = json["video_balancer"]["m3u8"];
const m3u8 = await fetch(url);
// console.log("m3u8 raw resp:\n", m3u8, "\n");

// console.log("url:\n", url, "\n");

const m3u8Text = await m3u8.text();
debug("m3u8Text:\n", m3u8Text, "\n");

const m3u8Arr = m3u8Text.split("\n");
const resolutionIndex = m3u8Arr.findIndex(s => s.includes(resolution));

if (resolutionIndex === -1) {
    console.error(`\nError: Resolution "${resolution}" not found for this video.`);
    
    const availableRes = m3u8Arr
        .filter(s => s.includes('RESOLUTION='))
        .map(s => s.match(/RESOLUTION=([0-9x]+)/)?.[1])
        .filter(Boolean);
        
    console.log(`Available resolutions for this video: ${availableRes.join(', ')}`);
    process.exit(1);
}

const m3u8URL = m3u8Arr[resolutionIndex + 1];
const qualResp = await fetch(m3u8URL);

debug("raw resp:\n", qualResp, "\n");

const text = await qualResp.text();

debug("resp text:\n" + text + "\n");

const segments = text.split("\n").filter(s => s.endsWith('.ts'));
debug("all segments:\n", segments, "\n");


if (!fs.existsSync(downloadDir)) {
    fs.mkdirSync(downloadDir);
}

const safeTitle = json.title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
const cleanTitle = safeTitle.replace(/[\s.]+$/, '') || 'untitled_video';

const outputFile = path.join(downloadDir, `${cleanTitle}${resolution}.ts`);
const writeStream = fs.createWriteStream(outputFile);

const baseURL = m3u8URL.substring(0, m3u8URL.lastIndexOf('/') + 1);
for (let i = 0; i < segments.length; i++) {
    console.log(`Downloading segment ${i + 1}/${segments.length}`);
    const segmentResponse = await fetch(baseURL + segments[i]);
    const buffer = await segmentResponse.arrayBuffer();
    
    // Backpressure handling (prevents memory crashes on large files)
    if (!writeStream.write(Buffer.from(buffer))) {
        await new Promise(resolve => writeStream.once('drain', resolve));
    }
}

writeStream.end();
writeStream.on('finish', () => {
    console.log(`\nVideo downloaded successfully: ${outputFile}`);
});
