/**
 * Régression bug audit "Secret JWT de fallback faible codé en dur" :
 * AuthModule ne doit plus démarrer silencieusement avec un secret par défaut connu
 * quand JWT_SECRET est absent — cf. docs/audit/2026-07-13-rapport.md.
 */
import 'reflect-metadata';

describe('AuthModule — JWT_SECRET obligatoire, aucun secret de fallback', () => {
  const previousJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
    jest.resetModules();
  });

  it("échoue au chargement du module si JWT_SECRET est absent", () => {
    delete process.env.JWT_SECRET;
    jest.resetModules();
    expect(() => require('./auth.module')).toThrow(/JWT_SECRET/);
  });

  it("charge normalement le module quand JWT_SECRET est renseigné", () => {
    process.env.JWT_SECRET = 'un-secret-de-test-suffisamment-long';
    jest.resetModules();
    expect(() => require('./auth.module')).not.toThrow();
  });
});
