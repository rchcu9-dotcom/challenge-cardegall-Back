import * as dotenv from 'dotenv';

// Doit être importé en tout premier dans main.ts : les imports sont compilés en
// require() exécutés dans l'ordre du fichier, et AuthModule lit process.env.JWT_SECRET
// dès son chargement (argument du décorateur @Module). Si ce fichier n'est pas importé
// avant AppModule, les variables d'environnement ne sont pas encore chargées et le
// démarrage échoue avec "JWT_SECRET est requis".
dotenv.config({ path: '.env.local' });
dotenv.config();
