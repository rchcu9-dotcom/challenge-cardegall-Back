import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import {
  AuthService,
  GoogleOAuthStrategy,
} from '@rchcu9-dotcom/auth-passport-back';
import { AUTH_SERVICE } from '../../domain/shared/tokens';
import { UsersModule } from '../http/users/users.module';
import { AuthController } from './auth.controller';
import { JwtAuthService } from './jwt-auth.service';

/**
 * Aucun secret de fallback : NODE_ENV n'est positionné nulle part explicitement sur les
 * environnements réels (cf. Dockerfile, runner stage), donc un fallback conditionné à
 * NODE_ENV === 'production' resterait silencieusement actif en production. JWT_SECRET est
 * documenté comme obligatoire dans back/.env.example (local) et sur chaque environnement
 * déployé — son absence doit faire échouer le démarrage plutôt que signer des tokens avec
 * un secret connu et versionné dans le code source.
 */
function requireJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      "JWT_SECRET est requis (aucun secret de fallback) : positionnez cette variable d'environnement (cf. back/.env.example).",
    );
  }
  return secret;
}

@Global()
@Module({
  imports: [
    UsersModule,
    PassportModule,
    JwtModule.register({
      secret: requireJwtSecret(),
      signOptions: {
        expiresIn: (process.env.JWT_EXPIRES_IN ||
          '7d') as `${number}${'d' | 'h' | 'm' | 's'}`,
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    GoogleOAuthStrategy,
    { provide: AUTH_SERVICE, useClass: JwtAuthService },
  ],
  exports: [AUTH_SERVICE],
})
export class AuthModule {}
