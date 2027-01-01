/** How the houses of each city look: made up building by building, but after what is typical there. */
import type { PlantKind } from './plantShapes';

type RGB = readonly number[];

export interface CityStyle {
  /** wall colours of houses whose colour the map doesn't know */
  houses: readonly RGB[];
  /** which share of the houses is built of bricks, of cut stone and of concrete panels; the others are plastered */
  brick: number;
  stone: number;
  panels: number;
  /** cornices, bands and window surrounds; null: a paler tone of the wall */
  trim: RGB | null;
  /** half the width of windows, how much that varies, and their lower and upper edge: parts of a cell of the wall */
  window: readonly [number, number, number, number];
  frame: readonly [number, number, number];
  /** colour (0..1) and share of houses that have them */
  shutters: readonly [number, number, number, number];
  /** share of houses with balconies, and whether these run along whole floors */
  balconies: number;
  long: boolean;
  /** share of flat-topped houses that get a steep sheet-metal roof with dormers */
  mansard: number;
  /** shares: iron stairs on the front, wooden tanks and water butts on the roof, chimneys, coolers on the walls, signs over the street, awnings */
  escapes: number;
  tanks: number;
  chimneys: number;
  coolers: number;
  signs: number;
  awnings: number;
  /** roof edge: 0 a plain low wall, 1 a cornice that sticks out */
  cornice: number;
  /** openings in churches and palaces: 0 none, 1 pointed, 2 round */
  arches: 0 | 1 | 2;
  /** made-up towns nearby: how much they grow towers, and which share of the houses has a pitched roof */
  tall: number;
  /** only as many towers as the country has: a backdrop to streets that are real */
  modest?: boolean;
  pitched: number;
  /** which side of the street people drive on */
  left: boolean;
  /** colour of taxis, and their share of the cars */
  taxi: RGB;
  taxis: number;
  /** colour of the buses, and how many decks they have */
  bus: RGB;
  decks: 1 | 2;
  /** two kinds of trees, and the share of the second */
  trees: [PlantKind, PlantKind, number];
}

const base: CityStyle = {
  houses: [[214, 203, 184], [196, 180, 158], [178, 160, 142], [222, 215, 203], [205, 190, 166], [188, 186, 182]],
  brick: 0.1, stone: 0.1, panels: 0.1, trim: null,
  window: [0.17, 0.06, 0.26, 0.8], frame: [0.8, 0.79, 0.75], shutters: [0.2, 0.26, 0.2, 0],
  balconies: 0.2, long: false, mansard: 0, escapes: 0, tanks: 0.1, chimneys: 0.2, coolers: 0.2, signs: 0.1, awnings: 0.3, cornice: 0.5, arches: 0, tall: 0.1, pitched: 0.85, left: false,
  taxi: [230, 230, 225], taxis: 0.06, bus: [214, 218, 220], decks: 1, trees: ['leafy', 'fir', 0.04],
};
const like = (o: Partial<CityStyle>): CityStyle => ({ ...base, ...o });

export const STYLES: Record<string, CityStyle> = {
  paris: like({ bus: [150, 196, 176],
    houses: [[222, 208, 180], [214, 200, 172], [226, 216, 194], [208, 194, 168], [218, 206, 186]], brick: 0.04, stone: 0.9, panels: 0,
    window: [0.17, 0.03, 0.1, 0.84], shutters: [0.78, 0.76, 0.7, 0.35], balconies: 0.85, long: true, mansard: 0.85, chimneys: 0.9, coolers: 0, awnings: 0.5, cornice: 1, arches: 1,
  }),
  newyork: like({ bus: [220, 226, 232], tall: 0.8, pitched: 0.6,
    houses: [[146, 88, 68], [128, 76, 60], [168, 120, 92], [186, 168, 142], [120, 84, 70], [198, 186, 164], [156, 104, 80]], brick: 0.75, stone: 0.2, panels: 0,
    window: [0.17, 0.05, 0.24, 0.8], frame: [0.2, 0.2, 0.2], trim: [196, 186, 168], balconies: 0, escapes: 0.4, tanks: 0.55, coolers: 0.35, awnings: 0.45, cornice: 1, arches: 1, taxi: [238, 184, 24], taxis: 0.32,
  }),
  london: like({ bus: [176, 24, 24], decks: 2,
    houses: [[166, 132, 92], [150, 116, 84], [148, 84, 62], [176, 146, 108], [226, 220, 206], [160, 96, 72]], brick: 0.72, stone: 0.2, panels: 0,
    window: [0.16, 0.05, 0.2, 0.8], frame: [0.88, 0.88, 0.85], trim: [226, 220, 204], balconies: 0.12, chimneys: 0.95, coolers: 0, cornice: 0.7, arches: 1, left: true, taxi: [18, 18, 20], taxis: 0.2,
  }),
  rome: like({ bus: [170, 34, 36], trees: ['pine', 'cypress', 0.35],
    houses: [[214, 158, 102], [206, 138, 92], [222, 184, 132], [198, 124, 88], [228, 204, 164], [212, 170, 126]], brick: 0.06, stone: 0.12, panels: 0, trim: [232, 220, 196],
    window: [0.15, 0.04, 0.2, 0.78], shutters: [0.17, 0.25, 0.17, 0.75], balconies: 0.3, chimneys: 0.6, coolers: 0.25, awnings: 0.4, cornice: 1, taxi: [240, 240, 238],
  }),
  giza: like({ bus: [206, 60, 44], tall: 0.1, pitched: 0, trees: ['date', 'leafy', 0.3], houses: [[190, 158, 122], [176, 134, 104], [204, 180, 146], [168, 126, 100]], brick: 0.45, stone: 0, panels: 0.1, tanks: 0.6, coolers: 0.5, cornice: 0, balconies: 0.35, taxi: [240, 240, 238], taxis: 0.2 }),
  dubai: like({ bus: [196, 40, 44], tall: 0.9, pitched: 0, trees: ['date', 'leafy', 0.2], houses: [[226, 212, 186], [214, 196, 166], [234, 226, 210], [206, 190, 164]], brick: 0, stone: 0.15, panels: 0.4, coolers: 0.2, tanks: 0.2, cornice: 0.3, balconies: 0.5, chimneys: 0, taxi: [216, 196, 160], taxis: 0.16, arches: 2 }),
  agra: like({ bus: [206, 120, 40], tall: 0.05, pitched: 0.04, trees: ['leafy', 'cypress', 0.45], houses: [[196, 130, 98], [214, 186, 150], [178, 108, 84], [224, 206, 172], [168, 196, 196]], brick: 0.4, stone: 0.1, panels: 0, tanks: 0.7, coolers: 0.4, cornice: 0.2, balconies: 0.4, chimneys: 0, left: true }),
  mumbai: like({ bus: [184, 32, 30], decks: 2, tall: 0.5, pitched: 0.15, trees: ['leafy', 'date', 0.35], houses: [[214, 196, 160], [196, 168, 128], [206, 150, 116], [188, 178, 160], [222, 210, 184], [170, 186, 178]], brick: 0.08, stone: 0.25, panels: 0, tanks: 0.6, coolers: 0.75, signs: 0.3, awnings: 0.6, cornice: 0.8, balconies: 0.6, chimneys: 0, left: true, taxi: [30, 30, 32], taxis: 0.3, arches: 2 }),
  tokyo: like({ bus: [70, 150, 84], tall: 0.6, pitched: 0.6, trees: ['leafy', 'pine', 0.2], houses: [[214, 212, 206], [196, 190, 180], [178, 172, 164], [226, 224, 218], [186, 164, 142], [160, 158, 156]], brick: 0.12, stone: 0.05, panels: 0.4, window: [0.2, 0.08, 0.24, 0.8], coolers: 0.75, signs: 0.6, balconies: 0.7, long: true, tanks: 0.3, chimneys: 0, cornice: 0, left: true, taxi: [40, 60, 110], taxis: 0.2 }),
  hongkong: like({ bus: [206, 180, 40], decks: 2, tall: 1, pitched: 0.05, trees: ['leafy', 'date', 0.15], houses: [[214, 206, 192], [196, 180, 162], [204, 176, 160], [178, 186, 180], [222, 214, 190], [190, 168, 150]], brick: 0.04, stone: 0, panels: 0.5, window: [0.21, 0.06, 0.26, 0.8], coolers: 0.95, signs: 0.75, balconies: 0.35, tanks: 0.5, chimneys: 0, cornice: 0, left: true, taxi: [200, 30, 28], taxis: 0.4 }),
  singapore: like({ bus: [60, 150, 90], decks: 2, tall: 0.9, pitched: 0.4, trees: ['leafy', 'date', 0.4], houses: [[226, 216, 196], [206, 214, 206], [230, 206, 176], [214, 196, 186], [236, 230, 216]], brick: 0.03, stone: 0.05, panels: 0.35, shutters: [0.2, 0.36, 0.36, 0.4], coolers: 0.55, balconies: 0.5, chimneys: 0, cornice: 0.5, left: true, taxi: [40, 90, 160], taxis: 0.14 }),
  sydney: like({ bus: [60, 130, 196], tall: 0.6, pitched: 0.85, trees: ['leafy', 'date', 0.12], houses: [[196, 164, 120], [176, 140, 104], [214, 202, 180], [158, 98, 74], [222, 216, 204]], brick: 0.3, stone: 0.4, panels: 0.1, balconies: 0.45, cornice: 0.6, arches: 1, left: true, taxi: [240, 240, 238], taxis: 0.12 }),
  sanfrancisco: like({ bus: [196, 64, 48], tall: 0.6, pitched: 0.55, trees: ['leafy', 'date', 0.2], houses: [[218, 206, 182], [170, 188, 194], [206, 176, 150], [226, 218, 200], [186, 196, 176], [196, 158, 140], [150, 100, 80]], brick: 0.18, stone: 0.05, panels: 0, trim: [238, 234, 222], window: [0.19, 0.05, 0.22, 0.8], balconies: 0.1, escapes: 0.3, coolers: 0, cornice: 1, arches: 1, taxi: [236, 190, 30], taxis: 0.1 }),
  barcelona: like({ bus: [190, 30, 34], tall: 0.15, pitched: 0.6, trees: ['leafy', 'date', 0.15], houses: [[222, 190, 142], [208, 172, 126], [228, 208, 172], [198, 148, 116], [214, 182, 150], [190, 180, 160]], brick: 0.08, stone: 0.35, panels: 0, trim: [230, 218, 194], window: [0.16, 0.03, 0.08, 0.82], shutters: [0.3, 0.22, 0.14, 0.5], balconies: 0.92, coolers: 0.3, chimneys: 0.4, cornice: 1, awnings: 0.5, arches: 1, taxi: [240, 200, 20], taxis: 0.25 }),
};
export const styleOf = (id: string): CityStyle => STYLES[id] ?? base;
