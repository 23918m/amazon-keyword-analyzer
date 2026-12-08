// English search-term candidates based on the product labels, with no measured traffic.
const productGroups = [
  {
    id: 'four-six', name: '4/6位', labels: ['4位', '6位'],
    terms: [
      ['4 outlet power strip', '4 位插线板'],
      ['6 outlet power strip', '6 位插线板'],
      ['power strip with 4 outlets', '带 4 个插位的插线板'],
      ['power strip with 6 outlets', '带 6 个插位的插线板']
    ]
  },
  {
    id: '1500j', name: '1500J',
    terms: [
      ['1500 joule surge protector', '1500 焦耳浪涌保护器'],
      ['1500 joule power strip', '1500 焦耳插线板'],
      ['surge protector power strip 1500 joules', '1500 焦耳防浪涌插线板']
    ]
  },
  {
    id: '4000j-square', name: '4000J方孔',
    terms: [
      ['4000 joule surge protector', '4000 焦耳浪涌保护器'],
      ['4000 joule surge protector power strip', '4000 焦耳防浪涌插线板'],
      ['4000 joule power strip', '4000 焦耳插线板'],
      ['square outlet power strip', '方孔插线板（孔型英文叫法待核对）']
    ]
  },
  {
    id: '4000j-switches', name: '4000J独立开关',
    terms: [
      ['4000 joule surge protector', '4000 焦耳浪涌保护器'],
      ['power strip with individual switches', '独立开关插线板'],
      ['individually switched power strip', '各插位可独立开关的插线板'],
      ['4000 joule power strip with individual switches', '4000 焦耳独立开关插线板']
    ]
  },
  {
    id: 'double-row-15a', name: '双排15A',
    terms: [
      ['15 amp power strip', '15 安培插线板'],
      ['double row power strip', '双排插线板'],
      ['dual row outlet strip', '双排插座条'],
      ['15 amp dual row power strip', '15 安培双排插线板']
    ]
  }
];
