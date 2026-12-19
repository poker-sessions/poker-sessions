{
  description = "Poker sessions: dev shell for the web app";

  inputs.nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in {
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [
          nodejs_22 # npm, Vite, Vitest
          gh        # create the GitHub repos, turn on Pages
        ];
      };
    };
}
