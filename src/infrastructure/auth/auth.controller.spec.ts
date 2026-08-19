/**
 * Tests — AuthController : throttling + headers de sécurité helmet
 *
 * Couvre :
 *  1. Métadonnées @Throttle sur chaque handler (TTL et limite par route)
 *  2. Présence des headers helmet sur les réponses HTTP
 *  3. HTTP 429 après dépassement de la limite sur POST /auth/dev-login (5/min)
 *  4. HTTP 429 après dépassement de la limite sur GET /auth/google (10/min)
 *  5. Non-régression GET /auth/me : retourne 401 (et non 429) sous la limite globale
 *
 * Stratégie d'intégration :
 *  Chaque describe bloc HTTP crée sa propre instance de NestApplication
 *  (ThrottlerModule distinct = storage en mémoire vide). Cela isole les compteurs
 *  de throttling entre les blocs, sans dépendance à un état partagé.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const supertest: typeof import('supertest') = require('supertest');
import helmet from 'helmet';
import { AuthController } from './auth.controller';
import { GoogleConfiguredGuard } from './google-configured.guard';
import { UTILISATEUR_REPOSITORY } from '../../domain/shared/tokens';
import type { UtilisateurRepository } from '../../domain/utilisateur/repositories/utilisateur.repository.interface';
import type { Utilisateur } from '../../domain/utilisateur/entities/utilisateur.entity';

// Clés de métadonnées internes de @nestjs/throttler (non réexportées dans l'index public)
// Vérifiées dans dist/throttler.constants.js : THROTTLER_TTL = 'THROTTLER:TTL', THROTTLER_LIMIT = 'THROTTLER:LIMIT'
const THROTTLER_TTL_META = 'THROTTLER:TTL';
const THROTTLER_LIMIT_META = 'THROTTLER:LIMIT';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildUtilisateur(overrides: Partial<Utilisateur> = {}): Utilisateur {
  return {
    id: 'utilisateur-test',
    providerId: 'dev-test@example.com',
    provider: 'dev',
    displayName: 'Test User',
    email: 'test@example.com',
    role: 'membre',
    dateApparition: '2026-07-13T00:00:00.000Z',
    derniereConnexion: '2026-07-13T00:00:00.000Z',
    ...overrides,
  };
}

function buildMockRepo(): jest.Mocked<UtilisateurRepository> {
  return {
    findAll: jest.fn(),
    findById: jest.fn(),
    save: jest.fn(),
    findByProviderId: jest.fn(),
    updateRole: jest.fn(),
  } as jest.Mocked<UtilisateurRepository>;
}

/**
 * Crée une NestApplication minimale avec :
 *  - ThrottlerModule.forRoot (stockage in-memory = fresh à chaque appel)
 *  - ThrottlerGuard en APP_GUARD (identique à AppModule)
 *  - AuthController avec JwtModule et le repository mocké
 *  - helmet() appliqué manuellement (comme dans main.ts)
 *
 * Les routes Google (/auth/google, /auth/google/callback) retourneront HTTP 503
 * en test (GOOGLE_CLIENT_ID absent → GoogleConfiguredGuard bloque), ce qui est
 * voulu : on peut ainsi vérifier le 429 ThrottlerGuard à la 11e requête.
 */
async function createTestApp(mockRepo: jest.Mocked<UtilisateurRepository>): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
      JwtModule.register({ secret: 'test-secret', signOptions: { expiresIn: '1h' } }),
    ],
    controllers: [AuthController],
    providers: [
      { provide: UTILISATEUR_REPOSITORY, useValue: mockRepo },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      GoogleConfiguredGuard,
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.use(helmet());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  return app;
}

// ---------------------------------------------------------------------------
// Section 1 : métadonnées @Throttle — tests unitaires purs (pas de HTTP)
// ---------------------------------------------------------------------------

describe('AuthController — @Throttle decorator metadata', () => {
  it('POST /auth/dev-login : TTL = 60 000 ms, limit = 5 par minute', () => {
    const ttl = Reflect.getMetadata(
      THROTTLER_TTL_META + 'default',
      AuthController.prototype.devLogin,
    );
    const limit = Reflect.getMetadata(
      THROTTLER_LIMIT_META + 'default',
      AuthController.prototype.devLogin,
    );
    expect(ttl).toBe(60_000);
    expect(limit).toBe(5);
  });

  it('GET /auth/google : TTL = 60 000 ms, limit = 10 par minute', () => {
    const ttl = Reflect.getMetadata(
      THROTTLER_TTL_META + 'default',
      AuthController.prototype.googleLogin,
    );
    const limit = Reflect.getMetadata(
      THROTTLER_LIMIT_META + 'default',
      AuthController.prototype.googleLogin,
    );
    expect(ttl).toBe(60_000);
    expect(limit).toBe(10);
  });

  it('GET /auth/google/callback : TTL = 60 000 ms, limit = 10 par minute', () => {
    const ttl = Reflect.getMetadata(
      THROTTLER_TTL_META + 'default',
      AuthController.prototype.googleCallback,
    );
    const limit = Reflect.getMetadata(
      THROTTLER_LIMIT_META + 'default',
      AuthController.prototype.googleCallback,
    );
    expect(ttl).toBe(60_000);
    expect(limit).toBe(10);
  });

  it('GET /auth/me : aucune surcharge @Throttle — hérite de la limite globale (60/min)', () => {
    const ttl = Reflect.getMetadata(
      THROTTLER_TTL_META + 'default',
      AuthController.prototype.me,
    );
    const limit = Reflect.getMetadata(
      THROTTLER_LIMIT_META + 'default',
      AuthController.prototype.me,
    );
    expect(ttl).toBeUndefined();
    expect(limit).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Section 2 : headers de sécurité helmet (intégration HTTP)
// ---------------------------------------------------------------------------

describe('AuthController — headers de sécurité helmet (intégration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp(buildMockRepo());
  });

  afterAll(async () => {
    await app.close();
  });

  it("x-content-type-options: nosniff est présent sur la réponse de GET /auth/me", async () => {
    // 401 attendu (aucun token JWT fourni), mais les headers helmet doivent être là
    const res = await supertest(app.getHttpServer()).get('/auth/me');
    expect(res.status).toBe(401);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it("x-frame-options: SAMEORIGIN est présent sur la réponse de GET /auth/me", async () => {
    const res = await supertest(app.getHttpServer()).get('/auth/me');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it("x-dns-prefetch-control: off est présent sur la réponse de GET /auth/me", async () => {
    const res = await supertest(app.getHttpServer()).get('/auth/me');
    expect(res.headers['x-dns-prefetch-control']).toBe('off');
  });
});

// ---------------------------------------------------------------------------
// Section 3 : rate limiting POST /auth/dev-login — limite 5/min
// ---------------------------------------------------------------------------

describe('AuthController — rate limiting POST /auth/dev-login (limite = 5/min)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const mockRepo = buildMockRepo();
    const savedUser = buildUtilisateur();
    // Le mock permet aux 5 premières requêtes de réussir (HTTP 200 + token)
    mockRepo.findByProviderId.mockResolvedValue(null);
    mockRepo.save.mockResolvedValue(savedUser);
    app = await createTestApp(mockRepo);
  });

  afterAll(async () => {
    await app.close();
  });

  it('les 5 premières requêtes passent, la 6e reçoit HTTP 429 (ThrottlerException)', async () => {
    const server = app.getHttpServer();
    const body = { email: 'ratelimit@example.com', displayName: 'Rate Limit Test' };

    // Requêtes 1–5 : en dessous de la limite → pas de 429
    for (let i = 1; i <= 5; i++) {
      const res = await supertest(server)
        .post('/auth/dev-login')
        .send(body)
        .set('Content-Type', 'application/json');
      expect(res.status).not.toBe(429);
    }

    // 6e requête : dépasse la limite → HTTP 429
    const blocked = await supertest(server)
      .post('/auth/dev-login')
      .send(body)
      .set('Content-Type', 'application/json');
    expect(blocked.status).toBe(429);
  });
});

// ---------------------------------------------------------------------------
// Section 4 : rate limiting GET /auth/google — limite 10/min
// ---------------------------------------------------------------------------

describe('AuthController — rate limiting GET /auth/google (limite = 10/min)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp(buildMockRepo());
  });

  afterAll(async () => {
    await app.close();
  });

  it(
    'les 10 premières requêtes sont 503 (Google non configuré en test),' +
      ' la 11e reçoit HTTP 429 (ThrottlerException)',
    async () => {
      const server = app.getHttpServer();

      // Requêtes 1–10 : ThrottlerGuard laisse passer (compteur < 10),
      // GoogleConfiguredGuard bloque avec 503 (GOOGLE_CLIENT_ID absent en test)
      for (let i = 1; i <= 10; i++) {
        const res = await supertest(server).get('/auth/google');
        expect(res.status).not.toBe(429);
      }

      // 11e requête : ThrottlerGuard déclenche HTTP 429
      const blocked = await supertest(server).get('/auth/google');
      expect(blocked.status).toBe(429);
    },
  );
});

// ---------------------------------------------------------------------------
// Section 5bis : POST /auth/dev-login ne doit jamais accorder le rôle admin
// (régression bug "Élévation de privilège admin non authentifiée via
// POST /auth/dev-login" — cf. docs/audit/2026-07-13-rapport.md)
// ---------------------------------------------------------------------------

describe('AuthController — POST /auth/dev-login ne peut jamais accorder le rôle admin', () => {
  let app: INestApplication;
  let mockRepo: jest.Mocked<UtilisateurRepository>;
  const previousBootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;

  beforeAll(async () => {
    process.env.ADMIN_BOOTSTRAP_EMAIL = 'admin-bootstrap@example.com';
    mockRepo = buildMockRepo();
    mockRepo.findByProviderId.mockResolvedValue(null);
    mockRepo.save.mockImplementation((utilisateur) =>
      Promise.resolve(utilisateur as Utilisateur),
    );
    app = await createTestApp(mockRepo);
  });

  afterAll(async () => {
    process.env.ADMIN_BOOTSTRAP_EMAIL = previousBootstrapEmail;
    await app.close();
  });

  it("crée un utilisateur 'membre' (pas admin) même avec l'email ADMIN_BOOTSTRAP_EMAIL, faute de preuve d'authentification réelle", async () => {
    const res = await supertest(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email: 'admin-bootstrap@example.com', displayName: 'Attaquant' })
      .set('Content-Type', 'application/json');

    expect(res.status).toBe(201);
    expect(mockRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'membre' }),
    );
  });
});

// ---------------------------------------------------------------------------
// Section 5 : GET /auth/me — non-régression sous la limite globale (60/min)
// ---------------------------------------------------------------------------

describe('AuthController — GET /auth/me : non-régression sous la limite globale', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp(buildMockRepo());
  });

  afterAll(async () => {
    await app.close();
  });

  it('retourne HTTP 401 (et non 429) sans token JWT — ThrottlerGuard laisse passer', async () => {
    const res = await supertest(app.getHttpServer()).get('/auth/me');
    // 401 = UnauthorizedException (pas de token), pas de throttling déclenché
    expect(res.status).toBe(401);
  });
});
