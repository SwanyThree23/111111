import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const REGION  = process.env.AWS_REGION  || 'us-east-1';
export const BUCKET = process.env.S3_BUCKET || 'seewhy-recordings';

function makeClient() {
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) return null;
  return new S3Client({
    region: REGION,
    credentials: {
      accessKeyId:     process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });
}

let _s3: S3Client | null = null;
function s3(): S3Client {
  if (!_s3) _s3 = makeClient();
  if (!_s3) throw new Error('AWS credentials not configured — set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
  return _s3;
}

export async function uploadChunk(key: string, body: Buffer, contentType = 'video/webm'): Promise<void> {
  await s3().send(new PutObjectCommand({
    Bucket: BUCKET,
    Key:    key,
    Body:   body,
    ContentType: contentType,
  }));
}

export async function presignDownload(key: string, expiresIn = 3600): Promise<string> {
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn });
}
