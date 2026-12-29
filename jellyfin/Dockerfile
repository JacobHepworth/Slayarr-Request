# Builds the plugin: docker build -f jellyfin/Dockerfile --output dist/jellyfin .
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
WORKDIR /src/jellyfin
COPY jellyfin/SlayarrRequests.csproj ./
RUN dotnet restore
COPY jellyfin/*.cs ./
COPY web /src/web
RUN dotnet build --no-restore -c Release -o /out
FROM scratch
COPY --from=build /out/SlayarrRequests.dll /SlayarrRequests/
COPY jellyfin/meta.json /SlayarrRequests/
