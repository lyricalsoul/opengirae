defmodule GiraeLive.Endpoint do
  use Phoenix.Endpoint, otp_app: :girae_live

  # wss://girae.io/live/websocket
  socket "/live", GiraeLive.Page,
    websocket: [log: false, timeout: 75_000, max_frame_size: 8_192],
    longpoll: false

  plug :answer

  defp answer(%{path_info: ["health"]} = conn, _), do: Plug.Conn.send_resp(conn, 200, "ok")
  defp answer(conn, _), do: Plug.Conn.send_resp(conn, 404, "")
end
