import { styleOf, type CityStyle } from '../render/cityStyle';

type RGB = readonly number[];

/** What houses look like in each part of the world. The map knows outlines, streets and some heights; for the rest this says what is usual there. */
export interface Look {
  style: CityStyle;
  /** storeys of an ordinary small house: from, to */
  floors: readonly [number, number];
  /** what sloping roofs are covered with */
  tiles: readonly RGB[];
  /** how steep those are: height of the ridge by width of the house */
  steep: number;
  /** ground between the houses, and how much of it is paved over (0..1) */
  yard: RGB;
  paved: number;
  /** streets here are this much as wide as usual */
  streets: number;
  /** ordinary fields, m: along and across */
  fields: readonly [number, number];
}

const TERRACOTTA: RGB[] = [[166, 96, 66], [150, 84, 60], [178, 112, 80], [142, 92, 72], [170, 124, 96]];
const BROWN: RGB[] = [[124, 74, 58], [98, 66, 56], [84, 80, 80], [72, 72, 78], [136, 84, 62], [108, 84, 72]];
const SLATE: RGB[] = [[84, 86, 92], [96, 92, 90], [112, 78, 64], [70, 72, 78], [104, 98, 94]];
const SHINGLE: RGB[] = [[104, 98, 92], [84, 80, 78], [122, 108, 96], [134, 124, 114], [72, 74, 80], [112, 92, 80]];
const KAWARA: RGB[] = [[62, 66, 74], [82, 86, 92], [96, 84, 76], [70, 76, 92], [104, 100, 96], [50, 52, 58], [118, 92, 78]];
const METAL: RGB[] = [[142, 138, 132], [150, 104, 78], [122, 86, 68], [164, 160, 152], [118, 124, 130], [134, 74, 58]];
const TROPIC: RGB[] = [[160, 92, 64], [138, 78, 58], [126, 118, 108], [112, 66, 54], [98, 110, 118], [172, 120, 90]];
const CHINESE: RGB[] = [[92, 92, 94], [108, 104, 100], [134, 82, 66], [84, 104, 132], [124, 118, 110]];
const NORTH: RGB[] = [[74, 74, 80], [122, 64, 52], [92, 88, 86], [62, 66, 70], [110, 72, 58]];

const GREEN: RGB = [112, 118, 78];
const DUST: RGB = [172, 150, 116];
const EARTH: RGB = [154, 124, 92];
const GREY: RGB = [142, 138, 130];

const look = (style: string | Partial<CityStyle>, o: Partial<Omit<Look, 'style'>>): Look => ({
  style: typeof style === 'string' ? styleOf(style) : { ...styleOf(''), ...style },
  floors: [1, 3], tiles: BROWN, steep: 0.38, yard: GREEN, paved: 0.35, streets: 1, fields: [260, 150], ...o,
});
const with_ = (id: string, o: Partial<CityStyle>): Partial<CityStyle> => ({ ...styleOf(id), ...o });

const LOOKS = {
  japan: look(with_('tokyo', { pitched: 0.86, tall: 0.5, tanks: 0.05, signs: 0.25, brick: 0.04, panels: 0.5, houses: [[222, 220, 214], [206, 198, 184], [190, 180, 166], [232, 230, 224], [176, 164, 150], [150, 146, 142], [214, 204, 190]] }), { floors: [2, 2.6], tiles: KAWARA, steep: 0.24, yard: [150, 146, 136], paved: 0.62, streets: 0.72, fields: [100, 46] }),
  korea: look(with_('tokyo', { pitched: 0.25, tall: 0.9, brick: 0.45, panels: 0.3, taxi: [220, 220, 214] }), { floors: [1, 4], tiles: [...KAWARA, [58, 96, 78], [64, 84, 120]], steep: 0.24, yard: GREY, paved: 0.7, streets: 0.8, fields: [100, 50] }),
  china: look({ houses: [[206, 200, 188], [186, 178, 166], [214, 206, 190], [172, 160, 146], [196, 176, 156]], brick: 0.16, panels: 0.4, stone: 0.04, tall: 0.95, pitched: 0.45, coolers: 0.8, chimneys: 0, cornice: 0.1, balconies: 0.5 }, { floors: [1, 4], tiles: CHINESE, steep: 0.28, yard: GREY, paved: 0.6, fields: [120, 50] }),
  india: look(with_('agra', { tall: 0.25, houses: [[206, 168, 132], [222, 206, 176], [190, 140, 112], [212, 190, 200], [176, 196, 196], [226, 196, 140], [200, 196, 188]], brick: 0.25 }), { floors: [1, 3.4], tiles: TROPIC, yard: [160, 138, 108], paved: 0.55, streets: 0.75, fields: [110, 60] }),
  arab: look(with_('dubai', { tall: 0.35, tanks: 0.5, coolers: 0.5 }), { floors: [1, 3.2], tiles: TERRACOTTA, yard: DUST, paved: 0.55, fields: [180, 110] }),
  egypt: look(with_('giza', { tall: 0.25 }), { floors: [2, 5], tiles: TERRACOTTA, yard: DUST, paved: 0.6, streets: 0.8, fields: [130, 60] }),
  maghreb: look({ houses: [[222, 208, 182], [206, 174, 142], [232, 226, 212], [196, 148, 118], [214, 192, 160]], brick: 0.1, panels: 0, pitched: 0.05, tall: 0.15, tanks: 0.4, coolers: 0.3, chimneys: 0, arches: 2 }, { floors: [1, 3.6], tiles: TERRACOTTA, yard: DUST, paved: 0.55, streets: 0.8, fields: [160, 90] }),
  africa: look({ houses: [[198, 170, 134], [214, 196, 164], [180, 146, 112], [206, 200, 188], [164, 128, 98]], brick: 0.15, panels: 0, pitched: 0.88, tall: 0.15, tanks: 0.15, coolers: 0.1, chimneys: 0, signs: 0.15, cornice: 0.1 }, { floors: [1, 1.5], tiles: METAL, steep: 0.22, yard: EARTH, paved: 0.5, fields: [110, 70] }),
  safrica: look({ houses: [[222, 210, 190], [206, 186, 158], [184, 152, 122], [228, 222, 210]], brick: 0.35, panels: 0, pitched: 0.9, tall: 0.4, chimneys: 0.15, left: true }, { floors: [1, 1.6], tiles: [...TERRACOTTA, ...METAL], steep: 0.28, yard: [148, 138, 96], paved: 0.35, fields: [600, 380] }),
  tropic: look(with_('singapore', { pitched: 0.88, tall: 0.45, coolers: 0.4 }), { floors: [1, 2.4], tiles: TROPIC, steep: 0.34, yard: [124, 122, 88], paved: 0.45, streets: 0.8, fields: [110, 60] }),
  singapore: look('singapore', { floors: [2, 4], tiles: TROPIC, yard: GREY, paved: 0.5 }),
  hongkong: look('hongkong', { floors: [3, 8], tiles: CHINESE, yard: GREY, paved: 0.75, streets: 0.85 }),
  latin: look({ houses: [[222, 190, 150], [206, 150, 118], [232, 220, 196], [188, 196, 180], [214, 172, 92], [196, 120, 96], [176, 192, 204]], brick: 0.25, stone: 0.02, panels: 0, pitched: 0.35, tall: 0.4, tanks: 0.55, chimneys: 0, cornice: 0.4, balconies: 0.3 }, { floors: [1, 2.6], tiles: [...TERRACOTTA, ...METAL], steep: 0.24, yard: [150, 136, 104], paved: 0.6, fields: [380, 220] }),
  brazil: look({ houses: [[226, 216, 196], [212, 180, 146], [232, 228, 218], [198, 160, 128], [206, 200, 186]], brick: 0.2, panels: 0.1, pitched: 0.82, tall: 0.85, tanks: 0.4, chimneys: 0, balconies: 0.4 }, { floors: [1, 2.2], tiles: TERRACOTTA, steep: 0.22, yard: [146, 124, 92], paved: 0.6, fields: [700, 420] }),
  usa: look({ houses: [[214, 208, 196], [188, 180, 166], [226, 222, 212], [162, 156, 148], [176, 186, 190], [198, 176, 148], [150, 110, 88]], brick: 0.22, stone: 0.02, panels: 0, pitched: 0.94, tall: 0.7, chimneys: 0.4, coolers: 0, balconies: 0.05, tanks: 0, cornice: 0.3, taxi: [236, 190, 30], taxis: 0.03 }, { floors: [1, 2.3], tiles: SHINGLE, steep: 0.42, yard: [110, 120, 74], paved: 0.25, streets: 1.25, fields: [800, 400] }),
  australia: look(with_('sydney', { pitched: 0.95, balconies: 0.1 }), { floors: [1, 1.9], tiles: [...TERRACOTTA.slice(0, 3), [88, 90, 96], [122, 120, 116], [64, 68, 74]], steep: 0.34, yard: [126, 124, 82], paved: 0.28, streets: 1.1, fields: [900, 600] }),
  britain: look(with_('london', { pitched: 0.95, tall: 0.25 }), { floors: [2, 2.9], tiles: [...SLATE, [124, 84, 64]], steep: 0.5, yard: [98, 112, 68], paved: 0.35, streets: 0.9, fields: [230, 180] }),
  france: look(with_('paris', { mansard: 0, tall: 0.1, pitched: 0.95, shutters: [0.5, 0.56, 0.6, 0.5] }), { floors: [1, 2.9], tiles: [[134, 88, 66], [92, 90, 94], [156, 108, 82], [112, 80, 66]], steep: 0.46, paved: 0.3 }),
  italy: look(with_('rome', { pitched: 0.93, tall: 0.05 }), { floors: [1, 4], tiles: TERRACOTTA, steep: 0.24, yard: [130, 124, 86], paved: 0.42, streets: 0.85 }),
  spain: look(with_('barcelona', { pitched: 0.85, tall: 0.1 }), { floors: [1, 4], tiles: TERRACOTTA, steep: 0.22, yard: [158, 138, 100], paved: 0.5, streets: 0.85 }),
  greece: look({ houses: [[234, 230, 220], [224, 214, 196], [214, 200, 176], [238, 236, 230]], brick: 0, stone: 0.1, panels: 0, pitched: 0.45, tall: 0.05, balconies: 0.85, long: true, coolers: 0.4, tanks: 0.3, chimneys: 0.2 }, { floors: [1, 4], tiles: TERRACOTTA, steep: 0.22, yard: [158, 142, 106], paved: 0.5, streets: 0.85 }),
  turkey: look({ houses: [[224, 202, 170], [212, 178, 150], [230, 220, 200], [196, 168, 150], [214, 196, 176]], brick: 0.05, panels: 0, pitched: 0.72, tall: 0.4, balconies: 0.7, tanks: 0.3, coolers: 0.3 }, { floors: [2, 5], tiles: TERRACOTTA, steep: 0.22, yard: [156, 140, 106], paved: 0.5, streets: 0.85 }),
  german: look({ houses: [[228, 218, 198], [214, 202, 182], [236, 232, 222], [206, 184, 152], [196, 190, 182]], brick: 0.16, stone: 0.05, panels: 0.06, pitched: 0.95, tall: 0.1, chimneys: 0.7, coolers: 0, tanks: 0 }, { floors: [2, 3], tiles: BROWN, steep: 0.62, yard: [102, 116, 66], paved: 0.32 }),
  lowlands: look({ houses: [[142, 92, 72], [162, 112, 86], [122, 82, 68], [214, 206, 194], [172, 134, 108]], brick: 0.85, stone: 0, panels: 0.05, pitched: 0.9, tall: 0.15, chimneys: 0.6, coolers: 0, tanks: 0 }, { floors: [2, 2.9], tiles: [...BROWN, [156, 88, 62]], steep: 0.56, yard: [102, 120, 66], paved: 0.42 }),
  nordic: look({ houses: [[142, 52, 44], [226, 214, 176], [232, 230, 224], [188, 176, 152], [110, 124, 132], [214, 180, 120]], brick: 0.12, stone: 0, panels: 0.1, pitched: 0.96, tall: 0.1, chimneys: 0.8, coolers: 0, tanks: 0, trees: ['fir', 'leafy', 0.4] }, { floors: [1, 2.4], tiles: NORTH, steep: 0.48, yard: [104, 116, 70], paved: 0.25 }),
  alps: look({ houses: [[232, 226, 212], [222, 208, 184], [146, 106, 74], [126, 90, 62], [238, 234, 226]], brick: 0, stone: 0.1, panels: 0, pitched: 0.97, tall: 0.05, balconies: 0.75, long: true, chimneys: 0.8, coolers: 0, tanks: 0, shutters: [0.24, 0.3, 0.2, 0.5], trees: ['fir', 'leafy', 0.4] }, { floors: [2, 3.2], tiles: [[112, 82, 66], [88, 78, 72], [128, 96, 78], [84, 84, 88]], steep: 0.36, yard: [98, 120, 62], paved: 0.28 }),
  east: look({ houses: [[214, 204, 186], [198, 176, 146], [224, 218, 206], [176, 158, 140], [186, 196, 190]], brick: 0.25, stone: 0.02, panels: 0.35, pitched: 0.92, tall: 0.35, chimneys: 0.5, coolers: 0.15, tanks: 0, trees: ['leafy', 'fir', 0.25] }, { floors: [1, 2.2], tiles: [...BROWN, ...METAL.slice(0, 3)], steep: 0.5, yard: [110, 114, 72], paved: 0.34 }),
  steppe: look({ houses: [[212, 204, 190], [188, 172, 150], [224, 220, 210], [172, 186, 198]], brick: 0.2, panels: 0.35, pitched: 0.88, tall: 0.2, chimneys: 0.5, tanks: 0, coolers: 0.1 }, { floors: [1, 1.6], tiles: [...METAL, [92, 110, 134], [84, 116, 92]], steep: 0.34, yard: [150, 134, 100], paved: 0.45, streets: 1.1 }),
  iran: look({ houses: [[206, 186, 154], [190, 164, 130], [218, 204, 180], [176, 150, 120]], brick: 0.5, panels: 0, pitched: 0.06, tall: 0.25, tanks: 0.2, coolers: 0.7, chimneys: 0.1 }, { floors: [1, 3.6], tiles: METAL, yard: DUST, paved: 0.6, streets: 0.85 }),
  himalaya: look({ houses: [[206, 150, 118], [222, 206, 180], [196, 130, 100], [214, 190, 196], [184, 196, 190]], brick: 0.45, pitched: 0.35, tall: 0.05, tanks: 0.6, chimneys: 0, left: true }, { floors: [1, 3.6], tiles: METAL, steep: 0.28, yard: [142, 128, 90], paved: 0.4, streets: 0.75 }),
} satisfies Record<string, Look>;

const WHERE: Record<keyof typeof LOOKS, string> = {
  japan: 'Japan', korea: 'South Korea;North Korea', china: 'China;Taiwan;Macau S.A.R', singapore: 'Singapore', hongkong: 'Hong Kong S.A.R.',
  india: 'India;Pakistan;Bangladesh;Sri Lanka', himalaya: 'Nepal;Bhutan;Afghanistan',
  arab: 'United Arab Emirates;Saudi Arabia;Qatar;Kuwait;Bahrain;Oman;Yemen;Iraq;Jordan;Syria;Palestine;Libya', egypt: 'Egypt;Sudan', maghreb: 'Morocco;Algeria;Tunisia;Mauritania;Mali;Niger;Chad;Djibouti;Somalia;Somaliland;Eritrea',
  iran: 'Iran;Uzbekistan;Turkmenistan;Tajikistan;Armenia;Azerbaijan',
  africa: 'Nigeria;Ghana;Benin;Togo;Ivory Coast;Burkina Faso;Cameroon;Senegal;The Gambia;Guinea;Guinea Bissau;Sierra Leone;Liberia;Kenya;Uganda;Tanzania;Rwanda;Burundi;Ethiopia;South Sudan;Congo (Brazzaville);Congo (Kinshasa);Gabon;Equatorial Guinea;Central African Republic;Angola;Zambia;Malawi;Mozambique;Madagascar;Comoros;Sao Tome and Principe;Cape Verde',
  safrica: 'South Africa;Namibia;Botswana;Zimbabwe;Lesotho;eSwatini',
  tropic: 'Indonesia;Malaysia;Thailand;Vietnam;Laos;Cambodia;Myanmar;Philippines;Brunei;East Timor;Papua New Guinea;Fiji;Samoa;Tonga;Vanuatu;Solomon Islands;Kiribati;Tuvalu;Palau;Marshall Islands;Federated States of Micronesia;Maldives;Mauritius;Seychelles;French Polynesia;New Caledonia;Guam',
  latin: 'Mexico;Guatemala;Honduras;El Salvador;Nicaragua;Costa Rica;Panama;Belize;Cuba;Dominican Republic;Haiti;Jamaica;Colombia;Venezuela;Ecuador;Peru;Bolivia;Chile;Guyana;Suriname;Trinidad and Tobago;Barbados;Grenada;Dominica;Saint Lucia;Saint Vincent and the Grenadines;Saint Kitts and Nevis;Antigua and Barbuda;Aruba;Curacao;Puerto Rico;United States Virgin Islands',
  brazil: 'Brazil;Paraguay;Argentina;Uruguay', usa: 'United States of America;Canada;Bermuda;The Bahamas', australia: 'Australia;New Zealand',
  britain: 'United Kingdom;Ireland;Isle of Man', france: 'France;Monaco', italy: 'Italy;San Marino;Vatican;Croatia;Slovenia;Albania;Montenegro;Bosnia and Herzegovina', spain: 'Spain;Portugal;Andorra;Gibraltar', greece: 'Greece;Cyprus;Northern Cyprus;Malta;Israel;Lebanon', turkey: 'Turkey;North Macedonia;Kosovo;Bulgaria;Georgia;Serbia',
  german: 'Germany;Czechia;Slovakia;Hungary;Romania;Luxembourg', lowlands: 'Netherlands;Belgium;Denmark', nordic: 'Norway;Sweden;Finland;Iceland;Estonia', alps: 'Austria;Switzerland;Liechtenstein', east: 'Poland;Lithuania;Latvia;Belarus;Ukraine;Moldova;Russia', steppe: 'Kazakhstan;Kyrgyzstan;Mongolia',
};
const BY_LAND = new Map(Object.entries(WHERE).flatMap(([k, lands]) => lands.split(';').map((l) => [l, LOOKS[k as keyof typeof LOOKS]] as const)));
export const lookOf = (land: string): Look => BY_LAND.get(land) ?? LOOKS.german;
export const hasLook = (land: string): boolean => BY_LAND.has(land);
