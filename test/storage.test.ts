import { afterEach, describe, expect, it, vi } from 'vitest';
import { BAR_MATS } from '../src/materials';
import { defaults } from '../src/presets';
import { decodeDesign, encodeDesign, listDesigns, sanitize, saveDesign } from '../src/storage';

describe('sanitize (arquivo importado)', () => {
  it('aceita design válido e completa parâmetros faltantes com os padrões', () => {
    const d = sanitize({ name: 'Meu', kind: 'hinged', params: { cwMass: 500 } });
    expect(d.kind).toBe('hinged');
    expect(d.params.cwMass).toBe(500);
    expect(d.params.longArm).toBe(defaults.longArm);
  });

  it('descarta valores não numéricos e chaves desconhecidas', () => {
    const d = sanitize({ kind: 'fixed', params: { cwMass: '<script>', longArm: NaN, evil: 1 } });
    expect(d.params.cwMass).toBe(defaults.cwMass);
    expect(d.params.longArm).toBe(defaults.longArm);
    expect('evil' in d.params).toBe(false);
  });

  it('rejeita tipo desconhecido ou lixo', () => {
    expect(() => sanitize({ kind: 'catapulta' })).toThrow();
    expect(() => sanitize(null)).toThrow();
    expect(() => sanitize({ kind: 'toString' })).toThrow();
  });

  it('design livre: esboço passa pela sanitização', () => {
    const d = sanitize({ kind: 'free', name: 'x', sketch: { bodies: [{ kind: 'disk', c: [0, 0.1], r: 0.1, mass: 1, role: 'projectile' }], joints: [{ kind: 'rope', a: 9 }] } });
    expect(d.kind).toBe('free');
    expect(d.sketch!.bodies).toHaveLength(1);
    expect(d.sketch!.joints).toHaveLength(0);
  });
});

describe('link de compartilhamento', () => {
  it('ida e volta: o design inteiro (nome com acento, parâmetros, material) sai igual', () => {
    const d = sanitize({ name: 'Máquina açaí ✓', kind: 'hinged', params: { cwMass: 777.5, slingLength: 3.21 }, spec: { arm: { mat: 'ipe', size: '6x12' } }, breakMode: 'design' });
    const back = decodeDesign(encodeDesign(d));
    expect(back).toEqual(d);
    expect(encodeDesign(d)).toMatch(/^[A-Za-z0-9_-]+$/); // fits a URL fragment as is
  });

  it('link quebrado ou malicioso é recusado', () => {
    expect(() => decodeDesign('###')).toThrow();
    expect(() => decodeDesign(encodeDesign({ kind: 'catapulta' } as never))).toThrow();
  });
});

describe('projetos salvos', () => {
  afterEach(() => vi.unstubAllGlobals());
  const own = { version: 2 as const, name: 'x', kind: 'hinged' as const, params: defaults, spec: { arm: { mat: 'u-ipe' } }, mats: { 'u-ipe': { label: 'Meu ipê', rho: 1000, fm: 1e8, fc0: 7e7, fv: 1e7, E: 1.8e10 } } };
  it('listar não devolve à tabela um material apagado, e o projeto continua com ele', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) });
    expect(saveDesign(own)).toBe(true);
    expect(listDesigns()[0].mats).toEqual(own.mats);
    expect(decodeDesign(encodeDesign(own)).mats).toEqual(own.mats);
    expect(BAR_MATS['u-ipe']).toBeUndefined();
  });
  it('avisa quando o navegador não grava', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('cheio'); } });
    expect(saveDesign(own)).toBe(false);
  });
});
