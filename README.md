# VersionHub

Gestionnaire de logiciels Windows avec inventaire local et suivi des mises à jour.

[**Télécharger la dernière version Windows**](https://github.com/Sooolis/Software-Manager/releases/latest)

## Fonctionnement

- L’inventaire est lu dans les entrées de désinstallation Windows, pour l’utilisateur et la machine. Certaines applications Microsoft Store ou portables peuvent ne pas y figurer.
- WinGet fournit les versions des applications associées à son catalogue. Les versions sont affichées progressivement pendant la recherche. Les applications sans correspondance portent le statut « Non associée ».
- Les versions du catalogue sont mises en cache pendant six heures. Le bouton **Actualiser** force une nouvelle recherche.
- Les mises à jour des logiciels sont lancées individuellement après confirmation. Les dates planifiées servent de rappel dans l’application.
- VersionHub vérifie la dernière release GitHub au démarrage. Depuis les paramètres ou le bandeau de notification, vous pouvez télécharger et lancer l’installateur Windows x64. VersionHub se ferme pour permettre l’installation.
- L’historique et les dates sont conservés localement. Les anciennes données de démonstration sont écartées lors de la migration.

L’installateur n’est pas signé. Windows peut afficher un avertissement lors de son lancement. Les versions antérieures à 0.2.0 doivent être mises à niveau manuellement une première fois.

## Développement

Prérequis de développement : Node.js, Rust, prérequis Tauri pour Windows et WinGet.

~~~powershell
npm.cmd ci
npm.cmd run tauri dev
~~~

~~~powershell
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
~~~

## Publication

Un tag correspondant aux versions de package.json, src-tauri/Cargo.toml et src-tauri/tauri.conf.json déclenche le workflow Windows. GitHub Actions compile l’installateur NSIS x64 et l’ajoute à la release. Le format du fichier VersionHub_VERSION_x64-setup.exe est utilisé par la mise à jour intégrée.
