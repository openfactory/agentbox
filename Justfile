idea_version := "2025.3.1"
idea_tarball := "dist/ideaIU-" + idea_version + ".tar.gz"

# Download IntelliJ IDEA Ultimate tarball (skips if already present)
download-idea:
    mkdir -p dist
    @test -f {{idea_tarball}} && echo "Already downloaded: {{idea_tarball}}" \
        || curl -fSL "https://download.jetbrains.com/idea/ideaIU-{{idea_version}}.tar.gz" \
           -o {{idea_tarball}}

# Build the agentbox-idea image (downloads tarball first if needed)
build-idea: download-idea
    docker compose -f docker-compose.yml -f docker-compose.intellij.yml build agentbox-idea

# Build the base agentbox image
build:
    docker compose build agentbox
