# Contributing to SmartMarkdown

Thank you for your interest in contributing to **SmartMarkdown**!

## Development Setup

1. Fork the repository and clone it locally.
2. Ensure you have **.NET 8 SDK** (or newer) on Windows 10/11.
3. Build the solution:
   ```powershell
   dotnet build SmartMarkdown.sln -c Release
   ```

## Running Tests

Before opening a Pull Request, please verify all tests pass:

```powershell
dotnet run --project tests/SmartMarkdown.Tests/SmartMarkdown.Tests.csproj
node tests/engine-tests.js
```

## Pull Request Guidelines

- Keep changes focused and modular.
- Update `CHANGELOG.md` and `README.md` if adding user-facing features.
- Ensure `dotnet build -c Release` compiles with zero errors and zero warnings.
