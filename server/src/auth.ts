import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { cfg } from './config';
import { store, newRow } from './store';
import { Account, User } from './entities';
export const Public = () => SetMetadata('public', true);
export const Admin = () => SetMetadata('admin', true);
export function session(user: any) {
  return { token: jwt.sign({ sub: user.id }, cfg.jwt, { expiresIn: user.role === 'admin' ? '8h' : '7d', issuer: 'huituai' }), user: { id: user.id, nickname: user.nickname, role: user.role } };
}
export async function findOrCreate(openid: string, nickname: string) {
  return store.atomic(async em => {
    let user = await em.getRepository(User).findOneBy({ openid });
    if (!user) {
      user = await em.getRepository(User).save(newRow({ openid, nickname, role: 'user' }));
      await em.getRepository(Account).save(newRow({ userId: user.id, available: 0, frozen: 0 }));
    }
    if (user.disabled) throw new ForbiddenException('账号已被停用');
    return session(user);
  });
}
@Injectable()
export class AuthGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const reflector = new Reflector();
    if (reflector.getAllAndOverride('public', [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    try {
      const raw = String(req.headers.authorization || '');
      if (!raw.startsWith('Bearer ')) throw new Error();
      // Accept pre-rename sessions until their original expiry.
      const payload = jwt.verify(raw.slice(7), cfg.jwt, { algorithms: ['HS256'], issuer: ['huituai', 'lumen'] }) as jwt.JwtPayload;
      const user = await store.repo(User).findOneBy({ id: payload.sub });
      if (!user || user.disabled) throw new Error();
      req.user = user;
    } catch { throw new UnauthorizedException('请先登录'); }
    if (reflector.getAllAndOverride('admin', [ctx.getHandler(), ctx.getClass()]) && req.user.role !== 'admin') throw new ForbiddenException('需要管理员权限');
    return true;
  }
}
