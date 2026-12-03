import type { VehicleInput } from '@/lib/smart-vehicle-api';

function creationShape(body: VehicleInput): string {
  return JSON.stringify({
    brand: body.brand.trim(), model: body.model.trim(), year: body.year, mileage: body.mileage,
    color: body.color.trim(), fuel: body.fuel.trim(), transmission: body.transmission.trim(),
    body_type: body.body_type.trim(), notes: body.notes.trim(),
  });
}

/** One form intent may have several unacknowledged payloads after transport failures. */
export class VehicleCreationAttempts {
  private readonly keys = new Map<string, string>();
  constructor(private readonly uuid = () => crypto.randomUUID()) {}

  keyFor(body: VehicleInput): string {
    const shape = creationShape(body);
    const previous = this.keys.get(shape);
    if (previous) return previous;
    // Never evict an uncertain attempt and silently create its vehicle again.
    if (this.keys.size >= 64) throw new Error('تلاش‌های ثبت نامشخص زیاد شده است. فهرست خودروها را بررسی کنید و فرم ثبت تازه باز کنید.');
    const key = this.uuid();
    this.keys.set(shape, key);
    return key;
  }

  clear(): void { this.keys.clear(); }
}
