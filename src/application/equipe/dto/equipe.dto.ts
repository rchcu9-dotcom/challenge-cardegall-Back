import {
  Equipe,
  StatutEquipe,
} from '../../../domain/equipe/entities/equipe.entity';

export interface EquipeDto {
  id: string;
  nom: string;
  capitaineUserId: string;
  capitainePseudo?: string;
  /** Donnée personnelle : présente uniquement dans les réponses destinées à un admin. */
  capitaineEmail?: string;
  nbJoueursApprox: number;
  nbFemininesEnvisage: number;
  commentaire?: string;
  statut: StatutEquipe;
  nbFemininesReel?: number;
  ordreArrivee?: number;
  dateInscription: string;
  dateEnrolement?: string;
}

/** Vue publique, sans l'email du capitaine. À utiliser par défaut. */
export function toEquipeDto(equipe: Equipe): EquipeDto {
  const dto: EquipeDto = { ...equipe };
  delete dto.capitaineEmail;
  return dto;
}

/** Vue complète, email du capitaine inclus. Réservée aux réponses destinées à un admin. */
export function toEquipeAdminDto(equipe: Equipe): EquipeDto {
  return { ...equipe };
}
