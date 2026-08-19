import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Utilisateur } from '../../../domain/utilisateur/entities/utilisateur.entity';
import type { UtilisateurRepository } from '../../../domain/utilisateur/repositories/utilisateur.repository.interface';
import { UTILISATEUR_REPOSITORY } from '../../../domain/shared/tokens';
import { ModifierRoleUtilisateurDto } from '../dto/modifier-role-utilisateur.dto';

@Injectable()
export class ModifierRoleUtilisateurUseCase {
  constructor(
    @Inject(UTILISATEUR_REPOSITORY)
    private readonly utilisateurs: UtilisateurRepository,
  ) {}

  async execute(
    id: string,
    dto: ModifierRoleUtilisateurDto,
  ): Promise<Utilisateur> {
    const utilisateur = await this.utilisateurs.findById(id);
    if (!utilisateur) {
      throw new NotFoundException(`Utilisateur ${id} introuvable`);
    }
    const estDemotionAdmin =
      utilisateur.role === 'admin' && dto.role !== 'admin';
    if (estDemotionAdmin) {
      const tous = await this.utilisateurs.findAll();
      const autresAdmins = tous.filter(
        (u) => u.id !== id && u.role === 'admin',
      );
      if (autresAdmins.length === 0) {
        throw new ConflictException(
          'Impossible de retirer le rôle admin du dernier administrateur restant.',
        );
      }
    }
    return this.utilisateurs.updateRole(id, dto.role);
  }
}
