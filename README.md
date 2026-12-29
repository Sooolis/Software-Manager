# VersionHub

Téléchargement de l’installateur Windows dans les [releases GitHub](https://github.com/Sooolis/Software-Manager/releases).

## Publication

Un tag de version, par exemple `v0.1.0`, déclenche GitHub Actions. Le workflow compile l’installateur NSIS Windows et l’ajoute à la release correspondante. Le numéro doit correspondre aux versions de `package.json`, `src-tauri/Cargo.toml` et `src-tauri/tauri.conf.json`.

Application de bureau Tauri pour suivre les versions des logiciels sous Windows.

## Démarrage

Prérequis de développement : Node.js, Rust et les prérequis Tauri pour Windows. WinGet doit être installé pour la détection et les mises à niveau Windows.

~~~powershell
npm.cmd install
npm.cmd run tauri dev
~~~

Pour produire une version distribuable :

~~~powershell
npm.cmd run tauri build
~~~

## Utilisation

Le tableau de bord démarre avec un inventaire de démonstration modifiable. Dans **Applications**, ajoutez ou modifiez les versions et les dates prévues. Dans **Mises à jour**, sélectionnez **Rechercher** pour interroger WinGet. Les résultats proviennent de WinGet et peuvent être mis à niveau individuellement après confirmation. Windows peut demander une autorisation supplémentaire.

Le suivi manuel et les résultats WinGet sont indépendants. Après une installation, vous pouvez marquer l’entrée correspondante comme étant à jour dans l’inventaire. L’historique conserve les modifications et les installations réussies. Les données sont stockées dans le stockage local de l’application. Les paramètres permettent un export JSON ou l’effacement de l’inventaire et de l’historique.

## Vérifications

~~~powershell
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
~~~

La version web permet de consulter et modifier le suivi local. Les commandes WinGet nécessitent l’application Tauri sous Windows. La lecture des résultats dépend du format de tableau produit par WinGet. Les conditions WinGet ne sont pas acceptées automatiquement. Si WinGet exige une acceptation, ouvrez WinGet directement pour consulter les conditions.

Le serveur de développement utilise le port 1422.
