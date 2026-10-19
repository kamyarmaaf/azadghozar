import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function client() {
  const calls = [];
  const exports = {};
  const source = readFileSync(new URL('../src/lib/listing-api.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  vm.runInNewContext(code, {
    exports, FormData, URLSearchParams,
    require: (name) => name === '@/lib/api' ? {
      apiRequest: async (path, options) => { calls.push({ path, ...options }); return { id: 1 }; },
    } : {},
  });
  return { api: exports, calls };
}
const input = {
  brand: 'Toyota', model: 'Camry', trim: '', year: '۲۰۲۴', plateType: 'national',
  freeZone: '', province: 'Tehran', city: 'Tehran', color: 'white', bodyType: 'sedan',
  engine: '', transmission: 'اتوماتیک', fuelType: 'بنزینی', drivetrain: 'دیفرانسیل جلو',
  mileage: '۱۲۰۰۰', condition: 'سالم', bodyCondition: 'بدون رنگ',
  chassisCondition: 'سالم و پلمپ', engineCondition: 'سالم', insuranceMonths: '',
  ownershipStatus: 'سند به نام فروشنده', description: '', priceType: 'contact',
  price: '', originalPrice: '', tradePossible: 'no', contactNumber: '09121111111',
  contactPreference: 'both', images: [], video: null,
};
test('editing sends cleared values and explicitly replaces all existing images', async () => {
  const { api, calls } = client();
  await api.updateVehicleListing(42, { ...input, retainedImageIds: [], removeVideo: true });
  const body = calls[0].body;
  assert.equal(body.get('clear_existing_images'), 'true');
  assert.equal(body.get('retained_image_ids'), null);
  for (const field of ['trim_name', 'engine_description', 'description', 'free_zone', 'insurance_months', 'price', 'original_price']) {
    assert.equal(body.get(field), '', field);
  }
  assert.equal(body.get('remove_video'), 'true');
  assert.equal(body.get('production_year'), '2024');
});
test('editing preserves the chosen image order and creation sends a stable retry key', async () => {
  const { api, calls } = client();
  await api.updateVehicleListing(42, { ...input, retainedImageIds: [30, 10, 20], removeVideo: false });
  assert.deepEqual(calls[0].body.getAll('retained_image_ids'), ['30', '10', '20']);
  await api.createVehicleListing({ ...input, submissionKey: 'same-attempt' });
  assert.equal(calls[1].headers['Idempotency-Key'], 'same-attempt');
});
