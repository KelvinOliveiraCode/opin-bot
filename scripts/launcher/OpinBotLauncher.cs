using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace OpinBotLauncher
{
    internal static class Program
    {
        [STAThread]
        private static int Main()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string projectDir = FindProjectDir(baseDir);
            if (projectDir == null)
            {
                Fail("Não encontrei a pasta do OPIN BOT com o arquivo server.mjs perto deste executável.");
                return 1;
            }

            string configPath = Path.Combine(projectDir, "config.json");
            int port = ReadPort(configPath);
            string url = "http://127.0.0.1:" + port + "/";
            string healthUrl = url + "api/state";
            string nodePath = FindNode(projectDir);

            if (!IsServerUp(healthUrl))
            {
                if (nodePath == null)
                {
                    Fail("Node.js não encontrado. O pacote traz runtime\\node\\node.exe; se ele não existir, instale o Node.js 22 ou mais recente e abra o OPIN BOT de novo.");
                    return 1;
                }

                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = nodePath;
                    psi.Arguments = "server.mjs";
                    psi.WorkingDirectory = projectDir;
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    psi.WindowStyle = ProcessWindowStyle.Hidden;
                    Process.Start(psi);
                }
                catch (Exception ex)
                {
                    Fail("Não foi possível iniciar o servidor do OPIN BOT.\n\n" + ex.Message);
                    return 1;
                }

                for (int i = 0; i < 60; i++)
                {
                    if (IsServerUp(healthUrl)) break;
                    Thread.Sleep(300);
                }
                if (!IsServerUp(healthUrl))
                {
                    Fail("O servidor do OPIN BOT não respondeu em http://127.0.0.1:" + port + ".\n\nVerifique se o Node.js está disponível e se a porta está livre.");
                    return 1;
                }
            }

            // O relay do navegador é opcional: se não subir, o servidor e a interface abrem do mesmo jeito.
            try
            {
                if (nodePath != null) EnsureRelay(projectDir, nodePath, configPath);
            }
            catch
            {
            }

            try
            {
                Process.Start(url);
            }
            catch (Exception ex)
            {
                Fail("O servidor está no ar, mas não consegui abrir o navegador.\n\n" + ex.Message + "\n\nAbra manualmente: " + url);
                return 1;
            }
            return 0;
        }

        private static string FindProjectDir(string baseDir)
        {
            string[] candidates = new string[]
            {
                baseDir,
                Path.Combine(baseDir, "OPIN BOT"),
                Path.Combine(baseDir, "opin-bot"),
                Path.Combine(baseDir, "OPINBOT")
            };
            foreach (string candidate in candidates)
            {
                if (File.Exists(Path.Combine(candidate, "server.mjs"))) return candidate;
            }
            return null;
        }

        private static int ReadPort(string configPath)
        {
            try
            {
                if (File.Exists(configPath))
                {
                    string text = File.ReadAllText(configPath);
                    Match match = Regex.Match(text, "\"port\"\\s*:\\s*(\\d+)", RegexOptions.IgnoreCase);
                    int port;
                    if (match.Success && Int32.TryParse(match.Groups[1].Value, out port) && port > 0 && port < 65536)
                    {
                        return port;
                    }
                }
            }
            catch
            {
            }
            return 4780;
        }

        private static string ReadRelayUrl(string configPath)
        {
            const string fallback = "http://127.0.0.1:19988";
            try
            {
                if (!File.Exists(configPath)) return fallback;
                string text = File.ReadAllText(configPath);
                Match match = Regex.Match(text, "\"relayUrl\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.IgnoreCase);
                if (!match.Success) return fallback;
                Uri uri;
                if (!Uri.TryCreate(match.Groups[1].Value.Trim(), UriKind.Absolute, out uri)) return fallback;
                if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return fallback;
                if (uri.Host != "127.0.0.1" && !string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)) return fallback;
                return uri.GetLeftPart(UriPartial.Authority);
            }
            catch
            {
                return fallback;
            }
        }

        private static void EnsureRelay(string projectDir, string nodePath, string configPath)
        {
            string script = Path.Combine(projectDir, "scripts", "browser-relay.mjs");
            if (!File.Exists(script)) return;

            string relayUrl = ReadRelayUrl(configPath);
            if (IsServerUp(relayUrl + "/health")) return;

            int relayPort = new Uri(relayUrl).Port;
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodePath;
            psi.Arguments = "\"scripts\\browser-relay.mjs\" --port " + relayPort;
            psi.WorkingDirectory = projectDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(psi);

            for (int i = 0; i < 24; i++)
            {
                if (IsServerUp(relayUrl + "/health")) return;
                Thread.Sleep(250);
            }
        }

        private static string FindNode(string projectDir)
        {
            try
            {
                string bundled = Path.Combine(projectDir, "runtime", "node", "node.exe");
                if (File.Exists(bundled)) return bundled;
            }
            catch
            {
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] dirs = pathEnv.Split(';');
            foreach (string dir in dirs)
            {
                string clean = dir.Trim().Trim('"');
                if (clean.Length == 0) continue;
                try
                {
                    string candidate = Path.Combine(clean, "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch
                {
                }
            }

            string[] folders = new string[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)
            };
            foreach (string folder in folders)
            {
                if (string.IsNullOrEmpty(folder)) continue;
                try
                {
                    string candidateFixed = Path.Combine(folder, "nodejs", "node.exe");
                    if (File.Exists(candidateFixed)) return candidateFixed;
                }
                catch
                {
                }
            }
            return null;
        }

        private static bool IsServerUp(string healthUrl)
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(healthUrl);
                request.Method = "GET";
                request.Timeout = 900;
                request.ReadWriteTimeout = 900;
                request.Proxy = null;
                request.AllowAutoRedirect = false;
                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                {
                    return (int)response.StatusCode == 200;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void Fail(string message)
        {
            MessageBox.Show(message, "OPIN BOT", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
