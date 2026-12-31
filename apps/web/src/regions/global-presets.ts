export interface GlobalCityPreset {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
}

export const GLOBAL_PRESETS: GlobalCityPreset[] = [
  { id: 'shanghai', name: '上海 陆家嘴', country: '中国', lat: 31.2397, lon: 121.4997 },
  { id: 'tokyo', name: '东京 涩谷', country: '日本', lat: 35.6595, lon: 139.7016 },
  { id: 'paris', name: '巴黎 埃菲尔', country: '法国', lat: 48.8584, lon: 2.2945 },
  { id: 'nyc', name: '纽约 曼哈顿', country: '美国', lat: 40.758, lon: -73.9855 },
  { id: 'london', name: '伦敦 泰晤士', country: '英国', lat: 51.5033, lon: -0.1195 },
  { id: 'seoul', name: '首尔 光化门', country: '韩国', lat: 37.5759, lon: 126.9769 },
];

