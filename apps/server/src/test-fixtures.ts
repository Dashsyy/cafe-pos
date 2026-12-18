import type { ProductInput } from '@cafe-pos/shared';

export const latte: ProductInput = {
  nameKm: 'កាហ្វេឡាតេ',
  nameEn: 'Latte',
  category: 'coffee',
  price: 250,
  optionGroups: [
    {
      nameKm: 'ទំហំ',
      nameEn: 'Size',
      kind: 'one',
      options: [
        { nameKm: 'តូច', nameEn: 'Small', priceDelta: 0 },
        { nameKm: 'ធំ', nameEn: 'Large', priceDelta: 50 },
      ],
    },
    {
      nameKm: 'បន្ថែម',
      nameEn: 'Extras',
      kind: 'many',
      options: [
        { nameKm: 'កាហ្វេបន្ថែម', nameEn: 'Extra shot', priceDelta: 50 },
        { nameKm: 'ស្ករតិច', nameEn: 'Less sweet', priceDelta: 0 },
      ],
    },
  ],
};

/** A tiny valid PNG (1 x 1 pixel). */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

