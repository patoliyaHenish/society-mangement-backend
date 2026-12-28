import fs from "fs/promises";
import path from "path";
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import dotenv from "dotenv";

dotenv.config();

const s3Client = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
  },
  forcePathStyle: true,
});

const getBucketName = () =>
  process.env.R2_BUCKET_NAME || process.env.AWS_S3_BUCKET || "";

const getPublicBaseUrl = () => {
  const base =
    process.env.R2_PUBLIC_URL ||
    `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${getBucketName()}`;
  return base.replace(/\/+$/, "");
};

export const extractS3Key = (fileUrlOrKey) => {
  if (!fileUrlOrKey) return null;
  const raw = String(fileUrlOrKey).trim();
  if (!raw) return null;
  const base = getPublicBaseUrl();
  if (raw.startsWith(base)) {
    return raw.slice(base.length).replace(/^\/+/, "");
  }
  try {
    const parsed = new URL(raw);
    return parsed.pathname.replace(/^\/+/, "");
  } catch {
    return raw.replace(/^\/+/, "");
  }
};

export const uploadFileToS3 = async (file, folder = "profiles") => {
  if (!file) return null;

  const bucket = getBucketName();
  const ext = path.extname(file.originalname || "");
  const key = `${folder}/${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

  const body = file.path ? await fs.readFile(file.path) : file.buffer;

  try {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: file.mimetype || "application/octet-stream",
      })
    );
  } finally {
    if (file.path) {
      await fs.unlink(file.path).catch(() => {});
    }
  }

  return {
    key,
    url: `${getPublicBaseUrl()}/${key}`,
  };
};

export const deleteFileFromS3 = async (fileUrlOrKey) => {
  const key = extractS3Key(fileUrlOrKey);
  if (!key) return;

  const bucket = getBucketName();
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );
};

export const updateFileInS3 = async (
  file,
  oldFileUrlOrKey,
  folder = "profiles"
) => {
  const uploaded = await uploadFileToS3(file, folder);
  if (oldFileUrlOrKey) {
    await deleteFileFromS3(oldFileUrlOrKey).catch((err) => {
      console.error("Failed to delete old S3 file:", err);
    });
  }
  return uploaded;
};

export default s3Client;
