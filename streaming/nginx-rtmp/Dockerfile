FROM tiangolo/nginx-rtmp:latest
COPY nginx.conf.template /etc/nginx/nginx.conf.template
COPY entrypoint.sh /entrypoint.sh
EXPOSE 1935 8080
ENTRYPOINT ["/entrypoint.sh"]
