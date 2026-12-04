import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { cfg } from './config';
import { store, newRow } from './store';
import { Media } from './entities';
export function mediaUrl(id: string) {
  const expires = Date.now() + 3600_000;
  const sig = createHmac('sha256', cfg.jwt).update(`${id}:${expires}`).digest('hex');
  return `${cfg.publicUrl}/api/media/${id}/file?expires=${expires}&sig=${sig}`;
}
export function validateMediaSignature(id: string, expires: string, sig: string) {
  if (!/^\d+$/.test(expires || '') || !/^[a-f0-9]{64}$/.test(sig || '') || Number(expires) < Date.now() || Number(expires) > Date.now() + 3600_000 + 5000) throw new ForbiddenException('文件链接已过期，请刷新作品列表');
  const expected = createHmac('sha256', cfg.jwt).update(`${id}:${expires}`).digest('hex');
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) throw new ForbiddenException('无效的文件链接');
}
export async function saveMedia(userId: string, input: Buffer, kind: string) {
  if (input.length > 20 * 1024 * 1024) throw new BadRequestException('图片不能超过 20MB');
  let buffer: Buffer, info: sharp.OutputInfo;
  try {
    const result = await sharp(input, { limitInputPixels: 40_000_000, animated: false }).rotate().png().toBuffer({ resolveWithObject: true });
    buffer = result.data; info = result.info;
  } catch { throw new BadRequestException('图片格式无效，支持 PNG、JPEG、WebP'); }
  const row = newRow({ userId, filename: '', mime: 'image/png', bytes: buffer.length, kind, width: info.width, height: info.height });
  row.filename = `${row.id}.png`;
  await mkdir(cfg.storage, { recursive: true });
  const path = resolve(cfg.storage, row.filename);
  await writeFile(path, buffer);
  try { await store.atomic(em => em.getRepository(Media).save(row)); } catch (error) { await unlink(path).catch(() => {}); throw error; }
  return { id: row.id, url: mediaUrl(row.id), width: info.width, height: info.height };
}
export async function readMedia(id: string, userId: string) {
  const media = await store.repo(Media).findOneBy({ id, userId });
  if (!media) throw new NotFoundException('图片不存在');
  return readFile(resolve(cfg.storage, media.filename));
}
