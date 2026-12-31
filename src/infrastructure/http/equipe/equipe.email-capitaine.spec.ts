import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { CalculerPlanningProvisoireUseCase } from '../../../application/equipe/use-cases/calculer-planning-provisoire.use-case';
import { CloturerEnrolementsUseCase } from '../../../application/equipe/use-cases/cloturer-enrolements.use-case';
import { DecloturerEnrolementsUseCase } from '../../../application/equipe/use-cases/decloturer-enrolements.use-case';
import { EnrolerEquipeUseCase } from '../../../application/equipe/use-cases/enroler-equipe.use-case';
import { InscrireEquipeUseCase } from '../../../application/equipe/use-cases/inscrire-equipe.use-case';
import { ListerEquipesUseCase } from '../../../application/equipe/use-cases/lister-equipes.use-case';
import { ReordonnerEquipesUseCase } from '../../../application/equipe/use-cases/reordonner-equipes.use-case';
import type { Equipe } from '../../../domain/equipe/entities/equipe.entity';
import {
  AUTH_SERVICE,
  ENROLEMENT_STATE_REPOSITORY,
  EQUIPE_REPOSITORY,
  UTILISATEUR_REPOSITORY,
} from '../../../domain/shared/tokens';
import type { RoleUtilisateur } from '../../../domain/utilisateur/entities/utilisateur.entity';
import { JwtAuthService } from '../../auth/jwt-auth.service';
import { AdminDetectorService } from '../shared/admin-detector.service';
import { AdminGuard } from '../shared/admin.guard';
import { EquipeController } from './equipe.controller';

const EMAIL = 'capitaine.dsi@orange.com';

const equipe: Equipe = {
  id: 'equipe-1',
  nom: 'DSI',
  capitaineUserId: 'demo-capitaine',
  capitainePseudo: 'CapiDSI',
  capitaineEmail: EMAIL,
  nbJoueursApprox: 10,
  nbFemininesEnvisage: 3,
  statut: 'enrolee',
  ordreArrivee: 1,
  dateInscription: '2026-06-13T00:00:00.000Z',
};

const { capitaineEmail: _email, ...equipeSansEmail } = equipe;

/** Routes HTTP réelles (guard global, JWT signé) ; seules la persistance et les use cases sont simulés. */
describe("Confidentialité de l'email du capitaine (HTTP)", () => {
  let app: INestApplication<Server>;
  let jwtService: JwtService;
  const save = jest.fn();

  beforeAll(async () => {
    const roles: Record<string, RoleUtilisateur> = {
      'uid-admin': 'admin',
      'uid-membre': 'membre',
      'uid-capitaine': 'capitaine',
    };
    const returns = (value: unknown) => ({
      execute: jest.fn().mockResolvedValue(value),
    });

    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'secret-de-test' })],
      controllers: [EquipeController],
      providers: [
        AdminDetectorService,
        { provide: APP_GUARD, useClass: AdminGuard },
        { provide: AUTH_SERVICE, useClass: JwtAuthService },
        {
          provide: UTILISATEUR_REPOSITORY,
          useValue: {
            findByProviderId: (uid: string) =>
              Promise.resolve(
                roles[uid] ? { providerId: uid, role: roles[uid] } : null,
              ),
            save,
          },
        },
        { provide: ListerEquipesUseCase, useValue: returns([equipe]) },
        { provide: InscrireEquipeUseCase, useValue: returns(equipe) },
        { provide: EnrolerEquipeUseCase, useValue: returns(equipe) },
        { provide: ReordonnerEquipesUseCase, useValue: returns([equipe]) },
        {
          provide: CloturerEnrolementsUseCase,
          useValue: returns({ equipes: [equipe], cloture: true }),
        },
        {
          provide: DecloturerEnrolementsUseCase,
          useValue: returns({ equipes: [equipe], cloture: false }),
        },
        { provide: CalculerPlanningProvisoireUseCase, useValue: returns({}) },
        {
          provide: EQUIPE_REPOSITORY,
          useValue: { findAll: () => Promise.resolve([equipe]) },
        },
        { provide: ENROLEMENT_STATE_REPOSITORY, useValue: {} },
      ],
    }).compile();

    app = module.createNestApplication();
    jwtService = module.get(JwtService);
    await app.init();
  });

  beforeEach(() => save.mockClear());
  afterAll(() => app.close());

  const bearer = (uid: string) => `Bearer ${jwtService.sign({ uid })}`;

  describe.each(['/equipes', '/equipes/enrolees'])('GET %s', (route) => {
    it("visiteur anonyme : 200, sans l'email", async () => {
      const res = await request(app.getHttpServer()).get(route).expect(200);

      expect(res.body).toEqual([equipeSansEmail]);
    });

    it.each(['uid-membre', 'uid-capitaine', 'uid-inconnu'])(
      "utilisateur connecté non admin (%s) : 200, sans l'email",
      async (uid) => {
        const res = await request(app.getHttpServer())
          .get(route)
          .set('Authorization', bearer(uid))
          .expect(200);

        expect(res.body).toEqual([equipeSansEmail]);
      },
    );

    it("jeton invalide ou expiré : 200, sans l'email", async () => {
      const expire = jwtService.sign({ uid: 'uid-admin' }, { expiresIn: -10 });
      for (const token of ['nimporte-quoi', expire]) {
        const res = await request(app.getHttpServer())
          .get(route)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        expect(res.body).toEqual([equipeSansEmail]);
      }
    });

    it("admin : 200, avec l'email, sans écriture en base", async () => {
      const res = await request(app.getHttpServer())
        .get(route)
        .set('Authorization', bearer('uid-admin'))
        .expect(200);

      expect(res.body).toEqual([equipe]);
      expect(save).not.toHaveBeenCalled();
    });
  });

  it("POST /equipes (public) ne renvoie pas l'email", async () => {
    const res = await request(app.getHttpServer())
      .post('/equipes')
      .send({})
      .expect(201);

    expect(res.body).toEqual(equipeSansEmail);
  });

  it.each([
    ['patch', '/equipes/equipe-1/enroler'],
    ['patch', '/equipes/reordonner'],
    ['post', '/equipes/cloturer-enrolements'],
    ['post', '/equipes/decloturer-enrolements'],
  ] as const)(
    "%s %s : refusé sans jeton, email présent pour l'admin",
    async (method, route) => {
      await request(app.getHttpServer())[method](route).send({}).expect(401);

      const res = await request(app.getHttpServer())
        [method](route)
        .set('Authorization', bearer('uid-admin'))
        .send({});

      expect(res.ok).toBe(true);
      expect(JSON.stringify(res.body)).toContain(EMAIL);
    },
  );
});
