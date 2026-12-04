import { EntitySchema } from 'typeorm';
type Columns = ConstructorParameters<typeof EntitySchema>[0]['columns'];
const text = { type: String, default: '' } as const;
const int = { type: Number, default: 0 } as const;
const json = { type: 'simple-json', default: '{}' } as const;
function entity(name: string, columns: Columns, indices: any[] = []) {
  return new EntitySchema<any>({ name, columns: { id: { type: String, primary: true }, createdAt: { type: String }, ...columns }, indices });
}
export const User = entity('User', { openid: { ...text, unique: true }, nickname: text, role: { ...text, default: 'user' }, passwordHash: text, disabled: { type: Boolean, default: false } });
export const Account = entity('Account', { userId: { ...text, unique: true }, available: int, frozen: int });
export const Ledger = entity('Ledger', { userId: text, kind: text, amount: int, available: int, frozen: int, reference: text, note: text }, [{ columns: ['userId', 'createdAt'] }]);
export const Model = entity('Model', { name: text, providerModel: text, kind: { ...text, default: 'image' }, enabled: { type: Boolean, default: true }, mode: { ...text, default: 'real' }, baseUrl: text, encryptedKey: text, pricePoints: int, costFen: int, sizes: json, description: text });
export const Task = entity('Task', { userId: text, modelId: text, prompt: text, size: text, quantity: int, referenceIds: json, status: text, reserved: int, charged: int, costFen: int, snapshot: json, outputs: json, error: text, updatedAt: text, deletedAt: text }, [{ columns: ['userId', 'createdAt'] }, { columns: ['status'] }]);
export const Media = entity('Media', { userId: text, filename: text, mime: text, bytes: int, kind: text, width: int, height: int });
export const Order = entity('Order', { userId: text, packageId: text, amountFen: int, points: int, status: text, channel: text, paidAt: text, expiresAt: text });
export const Package = entity('Package', { name: text, amountFen: int, points: int, enabled: { type: Boolean, default: true }, sort: int });
export const Audit = entity('Audit', { adminId: text, action: text, targetId: text, details: json });
export const NetworkSetting = entity('NetworkSetting', { proxyUrl: text });
export const schemas = [User, Account, Ledger, Model, Task, Media, Order, Package, Audit, NetworkSetting];
