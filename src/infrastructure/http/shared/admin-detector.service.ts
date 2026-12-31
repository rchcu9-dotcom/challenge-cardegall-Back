import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthServicePort } from '../../../domain/auth/ports/auth-service.port';
import {
  AUTH_SERVICE,
  UTILISATEUR_REPOSITORY,
} from '../../../domain/shared/tokens';
import type { UtilisateurRepository } from '../../../domain/utilisateur/repositories/utilisateur.repository.interface';
import { extractBearer } from './extract-bearer';

/**
 * Pour les routes publiques dont la réponse s'enrichit quand l'appelant est admin.
 * Contrairement à AdminGuard, ne rejette jamais la requête (jeton absent, invalide ou
 * expiré = visiteur anonyme) et n'écrit rien en base.
 */
@Injectable()
export class AdminDetectorService {
  constructor(
    @Inject(AUTH_SERVICE) private readonly authService: AuthServicePort,
    @Inject(UTILISATEUR_REPOSITORY)
    private readonly utilisateurRepository: UtilisateurRepository,
  ) {}

  async isAdmin(request: Request): Promise<boolean> {
    const token = extractBearer(request);
    if (!token) return false;

    const payload = await this.authService.validateToken(token);
    if (!payload) return false;

    const utilisateur = await this.utilisateurRepository.findByProviderId(
      payload.uid,
    );
    return utilisateur?.role === 'admin';
  }
}
