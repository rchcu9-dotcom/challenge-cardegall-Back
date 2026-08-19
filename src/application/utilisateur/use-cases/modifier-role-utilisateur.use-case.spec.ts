import { ConflictException, NotFoundException } from '@nestjs/common';
import { ModifierRoleUtilisateurUseCase } from './modifier-role-utilisateur.use-case';
import type { UtilisateurRepository } from '../../../domain/utilisateur/repositories/utilisateur.repository.interface';
import { Utilisateur } from '../../../domain/utilisateur/entities/utilisateur.entity';
import { ModifierRoleUtilisateurDto } from '../dto/modifier-role-utilisateur.dto';

function buildUtilisateur(overrides: Partial<Utilisateur> = {}): Utilisateur {
  return {
    id: 'utilisateur-1',
    providerId: 'demo-capitaine',
    provider: 'firebase',
    displayName: 'Capitaine Démo',
    email: 'capitaine.demo@orange.com',
    role: 'membre',
    dateApparition: '2026-06-13T00:00:00.000Z',
    ...overrides,
  };
}

describe('ModifierRoleUtilisateurUseCase', () => {
  let utilisateurs: jest.Mocked<UtilisateurRepository>;
  let useCase: ModifierRoleUtilisateurUseCase;

  beforeEach(() => {
    utilisateurs = {
      findAll: jest.fn(),
      findById: jest.fn(),
      save: jest.fn(),
      findByProviderId: jest.fn(),
      updateRole: jest.fn(),
    };
    useCase = new ModifierRoleUtilisateurUseCase(utilisateurs);
  });

  // AC-5 : utilisateur introuvable → NotFoundException, ni findAll ni updateRole appelés
  it("lève NotFoundException si l'utilisateur n'existe pas", async () => {
    utilisateurs.findById.mockResolvedValue(null);
    const dto: ModifierRoleUtilisateurDto = { role: 'admin' };

    await expect(useCase.execute('inconnu', dto)).rejects.toThrow(NotFoundException);
    expect(utilisateurs.findAll).not.toHaveBeenCalled();
    expect(utilisateurs.updateRole).not.toHaveBeenCalled();
  });

  // AC-3 : promotion membre → admin toujours autorisée, findAll court-circuité
  it('promeut un membre en admin via updateRole', async () => {
    const utilisateur = buildUtilisateur({ role: 'membre' });
    utilisateurs.findById.mockResolvedValue(utilisateur);
    utilisateurs.updateRole.mockResolvedValue({ ...utilisateur, role: 'admin' });
    const dto: ModifierRoleUtilisateurDto = { role: 'admin' };

    const result = await useCase.execute('utilisateur-1', dto);

    expect(utilisateurs.findById).toHaveBeenCalledWith('utilisateur-1');
    expect(utilisateurs.findAll).not.toHaveBeenCalled();
    expect(utilisateurs.updateRole).toHaveBeenCalledWith('utilisateur-1', 'admin');
    expect(result.role).toBe('admin');
  });

  // AC-2 : démotion admin → membre autorisée quand au moins un autre admin existe
  it('retire le rôle admin (admin -> membre) via updateRole', async () => {
    const utilisateur = buildUtilisateur({ id: 'utilisateur-1', role: 'admin' });
    utilisateurs.findById.mockResolvedValue(utilisateur);
    utilisateurs.findAll.mockResolvedValue([
      utilisateur,
      buildUtilisateur({ id: 'admin-2', role: 'admin' }),
    ]);
    utilisateurs.updateRole.mockResolvedValue({ ...utilisateur, role: 'membre' });
    const dto: ModifierRoleUtilisateurDto = { role: 'membre' };

    const result = await useCase.execute('utilisateur-1', dto);

    expect(utilisateurs.findAll).toHaveBeenCalled();
    expect(utilisateurs.updateRole).toHaveBeenCalledWith('utilisateur-1', 'membre');
    expect(result.role).toBe('membre');
  });

  // AC-1 : dernier admin → démotion bloquée par ConflictException, updateRole non appelé
  it('lève ConflictException si on tente de démettre le dernier administrateur', async () => {
    const utilisateur = buildUtilisateur({ id: 'utilisateur-1', role: 'admin' });
    utilisateurs.findById.mockResolvedValue(utilisateur);
    // Seul cet utilisateur est admin : aucun autre admin dans la liste
    utilisateurs.findAll.mockResolvedValue([utilisateur]);
    const dto: ModifierRoleUtilisateurDto = { role: 'membre' };

    await expect(useCase.execute('utilisateur-1', dto)).rejects.toThrow(ConflictException);
    await expect(useCase.execute('utilisateur-1', dto)).rejects.toThrow(
      'Impossible de retirer le rôle admin du dernier administrateur restant.',
    );
    expect(utilisateurs.updateRole).not.toHaveBeenCalled();
  });

  // AC-4 : no-op admin→admin autorisé, findAll court-circuité
  it("autorise la modification no-op admin→admin sans appeler findAll", async () => {
    const utilisateur = buildUtilisateur({ id: 'utilisateur-1', role: 'admin' });
    utilisateurs.findById.mockResolvedValue(utilisateur);
    utilisateurs.updateRole.mockResolvedValue({ ...utilisateur, role: 'admin' });
    const dto: ModifierRoleUtilisateurDto = { role: 'admin' };

    const result = await useCase.execute('utilisateur-1', dto);

    expect(utilisateurs.findAll).not.toHaveBeenCalled();
    expect(utilisateurs.updateRole).toHaveBeenCalledWith('utilisateur-1', 'admin');
    expect(result.role).toBe('admin');
  });
});
